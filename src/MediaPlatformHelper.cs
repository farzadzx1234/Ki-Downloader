using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace KiDownloader
{
    public static class MediaPlatformHelper
    {
        private static readonly SemaphoreSlim _ytDlpLock = new SemaphoreSlim(1, 1);

        public enum PlatformKind
        {
            None = 0,
            YouTube = 1,
            Instagram = 2,
            SoundCloud = 3,
            Spotify = 4
        }

        public static PlatformKind DetectPlatform(string url)
        {
            if (string.IsNullOrWhiteSpace(url)) return PlatformKind.None;
            Uri uri;
            if (!Uri.TryCreate(url.Trim(), UriKind.Absolute, out uri)) return PlatformKind.None;
            string host = uri.Host.ToLowerInvariant();

            if (host == "youtu.be" || host.EndsWith(".youtube.com") || host == "youtube.com" || host == "music.youtube.com")
                return PlatformKind.YouTube;
            if (host.EndsWith(".instagram.com") || host == "instagram.com")
                return PlatformKind.Instagram;
            if (host.EndsWith(".soundcloud.com") || host == "soundcloud.com" || host == "snd.sc")
                return PlatformKind.SoundCloud;
            if (host == "open.spotify.com" || host == "spotify.link")
                return PlatformKind.Spotify;

            return PlatformKind.None;
        }

        public static bool IsMediaPlatformUrl(string url)
        {
            return DetectPlatform(url) != PlatformKind.None;
        }

        public static bool IsAudioOnlyPlatform(PlatformKind kind)
        {
            return kind == PlatformKind.SoundCloud || kind == PlatformKind.Spotify;
        }

        private static string GetToolsDir()
        {
            string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            string dir = Path.Combine(appData, "Ki-Downloader", "tools");
            Directory.CreateDirectory(dir);
            return dir;
        }

        public static string FindExistingYtDlp()
        {
            string[] candidates = new[]
            {
                Path.Combine(GetToolsDir(), "yt-dlp.exe"),
                Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "tools", "yt-dlp.exe"),
                Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "yt-dlp.exe")
            };
            foreach (string c in candidates)
            {
                if (File.Exists(c)) return c;
            }

            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string dir in pathEnv.Split(';'))
            {
                if (string.IsNullOrWhiteSpace(dir)) continue;
                try
                {
                    string p = Path.Combine(dir.Trim(), "yt-dlp.exe");
                    if (File.Exists(p)) return p;
                }
                catch { }
            }
            return null;
        }

        public static async Task<string> EnsureYtDlpAsync(AppSettings settings, CancellationToken ct)
        {
            string existing = FindExistingYtDlp();
            if (!string.IsNullOrEmpty(existing)) return existing;

            await _ytDlpLock.WaitAsync(ct).ConfigureAwait(false);
            try
            {
                existing = FindExistingYtDlp();
                if (!string.IsNullOrEmpty(existing)) return existing;

                string targetPath = Path.Combine(GetToolsDir(), "yt-dlp.exe");
                string tmpPath = targetPath + ".tmp";
                string dlUrl = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe";

                ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12 | SecurityProtocolType.Tls11 | SecurityProtocolType.Tls;
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(dlUrl);
                req.Method = "GET";
                req.AllowAutoRedirect = true;
                req.Timeout = 60000;
                req.ReadWriteTimeout = 60000;
                req.UserAgent = "Ki-Downloader/" + DownloadEngine.AppVersion;

                if (settings != null && settings.Proxy != null)
                {
                    req.Proxy = NetworkHelper.BuildWebProxy(settings.Proxy, null);
                }

                using (CancellationTokenRegistration reg = ct.Register(delegate { try { req.Abort(); } catch { } }))
                using (HttpWebResponse resp = (HttpWebResponse)await req.GetResponseAsync().ConfigureAwait(false))
                using (Stream netStream = resp.GetResponseStream())
                using (FileStream fs = new FileStream(tmpPath, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    byte[] buf = new byte[65536];
                    int read;
                    while ((read = await netStream.ReadAsync(buf, 0, buf.Length, ct).ConfigureAwait(false)) > 0)
                    {
                        await fs.WriteAsync(buf, 0, read, ct).ConfigureAwait(false);
                    }
                }

                if (File.Exists(targetPath)) File.Delete(targetPath);
                File.Move(tmpPath, targetPath);
                return targetPath;
            }
            finally
            {
                _ytDlpLock.Release();
            }
        }

        private static string BuildProxyArg(AppSettings settings)
        {
            if (settings == null || settings.Proxy == null) return "";
            ProxySettings p = settings.Proxy;
            if (p.Mode == ProxyMode.Direct || p.Mode == ProxyMode.System) return "";
            string scheme = p.Mode == ProxyMode.Socks5 ? "socks5" : "http";
            string auth = "";
            if (!string.IsNullOrEmpty(p.Username))
            {
                auth = Uri.EscapeDataString(p.Username) + ":" + Uri.EscapeDataString(p.Password ?? "") + "@";
            }
            return string.Format(CultureInfo.InvariantCulture, "{0}://{1}{2}:{3}", scheme, auth, p.Host, p.Port);
        }

        private static string SanitizeFileName(string name, string fallback)
        {
            if (string.IsNullOrWhiteSpace(name)) return fallback;
            string clean = name.Trim();
            foreach (char ch in Path.GetInvalidFileNameChars())
            {
                clean = clean.Replace(ch, '_');
            }
            clean = Regex.Replace(clean, @"\s+", " ").Trim();
            if (clean.Length > 120) clean = clean.Substring(0, 120).Trim();
            return string.IsNullOrWhiteSpace(clean) ? fallback : clean;
        }

        private static async Task<string> ResolveSpotifyQueryAsync(string spotifyUrl, AppSettings settings, CancellationToken ct)
        {
            try
            {
                string oembed = "https://open.spotify.com/oembed?url=" + Uri.EscapeDataString(spotifyUrl);
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(oembed);
                req.Method = "GET";
                req.Timeout = 15000;
                req.UserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";
                if (settings != null && settings.Proxy != null) req.Proxy = NetworkHelper.BuildWebProxy(settings.Proxy, null);

                using (CancellationTokenRegistration reg = ct.Register(delegate { try { req.Abort(); } catch { } }))
                using (HttpWebResponse resp = (HttpWebResponse)await req.GetResponseAsync().ConfigureAwait(false))
                using (StreamReader sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                {
                    string json = await sr.ReadToEndAsync().ConfigureAwait(false);
                    JavaScriptSerializer ser = new JavaScriptSerializer();
                    Dictionary<string, object> dict = ser.Deserialize<Dictionary<string, object>>(json);
                    if (dict != null && dict.ContainsKey("title") && dict["title"] != null)
                    {
                        return dict["title"].ToString();
                    }
                }
            }
            catch { }
            return null;
        }

        public static async Task<ProbeResult> ProbeMediaAsync(string url, AppSettings settings, CancellationToken ct)
        {
            ProbeResult res = new ProbeResult { FinalUrl = url };
            try
            {
                PlatformKind kind = DetectPlatform(url);
                if (kind == PlatformKind.None)
                {
                    res.Error = "Unsupported media URL.";
                    return res;
                }

                string ytDlp = await EnsureYtDlpAsync(settings, ct).ConfigureAwait(false);
                if (ct.IsCancellationRequested) return res;

                string targetInput = url;
                if (kind == PlatformKind.Spotify)
                {
                    string spotifyTitle = await ResolveSpotifyQueryAsync(url, settings, ct).ConfigureAwait(false);
                    if (string.IsNullOrWhiteSpace(spotifyTitle))
                    {
                        res.Error = "Could not resolve Spotify track metadata.";
                        return res;
                    }
                    targetInput = "ytsearch1:" + spotifyTitle;
                }

                bool audioOnly = IsAudioOnlyPlatform(kind);
                string formatArg = audioOnly
                    ? "bestaudio[ext=m4a]/bestaudio"
                    : "best[ext=mp4]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/best";

                StringBuilder args = new StringBuilder();
                args.Append("--dump-single-json --no-warnings --no-playlist ");
                args.Append("-f \"").Append(formatArg).Append("\" ");
                string proxyUrl = BuildProxyArg(settings);
                if (!string.IsNullOrEmpty(proxyUrl))
                {
                    args.Append("--proxy \"").Append(proxyUrl).Append("\" ");
                }
                args.Append("\"").Append(targetInput.Replace("\"", "\\\"")).Append("\"");

                ProcessStartInfo psi = new ProcessStartInfo
                {
                    FileName = ytDlp,
                    Arguments = args.ToString(),
                    UseShellExecute = false,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    CreateNoWindow = true,
                    StandardOutputEncoding = Encoding.UTF8,
                    StandardErrorEncoding = Encoding.UTF8
                };

                using (Process proc = new Process { StartInfo = psi })
                {
                    proc.Start();
                    using (CancellationTokenRegistration reg = ct.Register(delegate { try { if (!proc.HasExited) proc.Kill(); } catch { } }))
                    {
                        Task<string> outTask = proc.StandardOutput.ReadToEndAsync();
                        Task<string> errTask = proc.StandardError.ReadToEndAsync();
                        await Task.WhenAll(outTask, errTask).ConfigureAwait(false);
                        proc.WaitForExit();

                        if (ct.IsCancellationRequested) return res;
                        string stdout = outTask.Result;
                        string stderr = errTask.Result;

                        if (proc.ExitCode != 0 || string.IsNullOrWhiteSpace(stdout))
                        {
                            res.Error = string.IsNullOrWhiteSpace(stderr) ? "Media extraction failed." : stderr.Trim();
                            return res;
                        }

                        JavaScriptSerializer ser = new JavaScriptSerializer { MaxJsonLength = 10485760 };
                        Dictionary<string, object> info = ser.Deserialize<Dictionary<string, object>>(stdout);
                        if (info != null && info.ContainsKey("entries") && info["entries"] is System.Collections.ArrayList)
                        {
                            System.Collections.ArrayList entries = (System.Collections.ArrayList)info["entries"];
                            if (entries.Count > 0 && entries[0] is Dictionary<string, object>)
                            {
                                info = (Dictionary<string, object>)entries[0];
                            }
                        }

                        string title = info != null && info.ContainsKey("title") && info["title"] != null
                            ? info["title"].ToString()
                            : kind.ToString() + "_media";
                        string ext = info != null && info.ContainsKey("ext") && info["ext"] != null
                            ? info["ext"].ToString().TrimStart('.')
                            : (audioOnly ? "m4a" : "mp4");

                        long size = 0;
                        if (info != null)
                        {
                            if (info.ContainsKey("filesize") && info["filesize"] != null)
                                long.TryParse(info["filesize"].ToString(), out size);
                            if (size <= 0 && info.ContainsKey("filesize_approx") && info["filesize_approx"] != null)
                                long.TryParse(info["filesize_approx"].ToString(), out size);
                        }

                        res.Success = true;
                        res.SupportsRange = true;
                        res.TotalBytes = Math.Max(0, size);
                        res.FileName = SanitizeFileName(title, "media") + "." + ext;
                        res.MimeType = audioOnly ? "audio/mp4" : "video/mp4";
                        return res;
                    }
                }
            }
            catch (Exception ex)
            {
                res.Error = ex.Message;
                return res;
            }
        }

        public static async Task<bool> DownloadMediaAsync(
            DownloadItem item,
            AppSettings settings,
            CancellationToken ct,
            Action<string> onError,
            Action onSaveState)
        {
            string ytDlp = await EnsureYtDlpAsync(settings, ct).ConfigureAwait(false);
            if (ct.IsCancellationRequested) return false;

            string rawUrl = item.Url;
            PlatformKind kind = DetectPlatform(rawUrl);
            string targetInput = rawUrl;

            if (kind == PlatformKind.Spotify)
            {
                string q = await ResolveSpotifyQueryAsync(rawUrl, settings, ct).ConfigureAwait(false);
                if (string.IsNullOrWhiteSpace(q))
                {
                    onError("Could not resolve Spotify track metadata.");
                    return false;
                }
                targetInput = "ytsearch1:" + q;
            }

            bool audioOnly = IsAudioOnlyPlatform(kind);
            string formatArg = audioOnly
                ? "bestaudio[ext=m4a]/bestaudio"
                : "best[ext=mp4]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/best";

            string folder = Path.GetDirectoryName(item.FinalFilePath);
            if (!string.IsNullOrEmpty(folder)) Directory.CreateDirectory(folder);

            StringBuilder args = new StringBuilder();
            args.Append("--continue --newline --no-playlist --no-warnings ");
            args.Append("-f \"").Append(formatArg).Append("\" ");
            args.Append("--progress-template \"download:KIDOWN|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s\" ");
            string proxyUrl = BuildProxyArg(settings);
            if (!string.IsNullOrEmpty(proxyUrl))
            {
                args.Append("--proxy \"").Append(proxyUrl).Append("\" ");
            }
            args.Append("-o \"").Append(item.FinalFilePath.Replace("\"", "\\\"")).Append("\" ");
            args.Append("\"").Append(targetInput.Replace("\"", "\\\"")).Append("\"");

            ProcessStartInfo psi = new ProcessStartInfo
            {
                FileName = ytDlp,
                Arguments = args.ToString(),
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                CreateNoWindow = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8
            };

            using (Process proc = new Process { StartInfo = psi })
            {
                proc.Start();
                using (CancellationTokenRegistration reg = ct.Register(delegate { try { if (!proc.HasExited) proc.Kill(); } catch { } }))
                {
                    StringBuilder errBuf = new StringBuilder();
                    Task errTask = Task.Run(async delegate
                    {
                        string errLine;
                        while ((errLine = await proc.StandardError.ReadLineAsync().ConfigureAwait(false)) != null)
                        {
                            errBuf.AppendLine(errLine);
                        }
                    });

                    string line;
                    while ((line = await proc.StandardOutput.ReadLineAsync().ConfigureAwait(false)) != null)
                    {
                        if (ct.IsCancellationRequested) break;
                        if (line.StartsWith("KIDOWN|", StringComparison.Ordinal))
                        {
                            string[] parts = line.Split('|');
                            if (parts.Length >= 6)
                            {
                                long dlBytes = 0;
                                long totBytes = 0;
                                long estBytes = 0;
                                double spd = 0;
                                double eta = 0;
                                long.TryParse(parts[1], NumberStyles.Any, CultureInfo.InvariantCulture, out dlBytes);
                                long.TryParse(parts[2], NumberStyles.Any, CultureInfo.InvariantCulture, out totBytes);
                                long.TryParse(parts[3], NumberStyles.Any, CultureInfo.InvariantCulture, out estBytes);
                                double.TryParse(parts[4], NumberStyles.Any, CultureInfo.InvariantCulture, out spd);
                                double.TryParse(parts[5], NumberStyles.Any, CultureInfo.InvariantCulture, out eta);

                                long effectiveTotal = totBytes > 0 ? totBytes : estBytes;
                                if (effectiveTotal > 0) item.TotalBytes = effectiveTotal;
                                if (dlBytes > 0) item.DownloadedBytes = dlBytes;
                                item.SpeedBps = spd > 0 ? spd : 0;
                                item.EtaSeconds = eta > 0 ? eta : 0;
                                item.StatusDetail = kind.ToString();
                            }
                        }
                    }

                    await errTask.ConfigureAwait(false);
                    proc.WaitForExit();

                    if (ct.IsCancellationRequested) return false;

                    if (proc.ExitCode == 0 && File.Exists(item.FinalFilePath))
                    {
                        long finalLen = new FileInfo(item.FinalFilePath).Length;
                        item.TotalBytes = finalLen;
                        item.DownloadedBytes = finalLen;
                        item.SpeedBps = 0;
                        item.EtaSeconds = 0;
                        item.Status = DownloadStatus.Completed;
                        item.CompletedAt = DateTime.UtcNow;
                        item.StatusDetail = kind.ToString() + " • Done";
                        if (onSaveState != null) onSaveState();
                        return true;
                    }

                    string errMsg = errBuf.ToString().Trim();
                    onError(string.IsNullOrWhiteSpace(errMsg) ? "Media download failed." : errMsg);
                    return false;
                }
            }
        }
    }
}
