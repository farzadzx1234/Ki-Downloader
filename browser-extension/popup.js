const KI = "http://127.0.0.1:45780";
const statusEl = document.getElementById("status");
const statusText = document.getElementById("statusText");
const verText = document.getElementById("verText");
const autoToggle = document.getElementById("autoToggle");
const toastToggle = document.getElementById("toastToggle");
const feedbackEl = document.getElementById("feedback");
const mediaHero = document.getElementById("mediaHero");
const mediaBadge = document.getElementById("mediaBadge");
const mediaTitle = document.getElementById("mediaTitle");
const downloadMediaBtn = document.getElementById("downloadMediaBtn");

let detectedMediaUrl = "";
let activeTabUrl = "";

fetch(`${KI}/api/ping`)
  .then((r) => r.json())
  .then((d) => {
    if (d && d.ok) {
      statusText.textContent = "Connected";
      statusEl.classList.remove("off");
      if (d.version) verText.textContent = `v${d.version} • Ready`;
    }
  })
  .catch(() => {
    statusText.textContent = "Offline";
    verText.textContent = "Open Ki-Downloader";
  });

chrome.storage.local.get({ autoIntercept: true, mediaToast: true }, (res) => {
  autoToggle.checked = res.autoIntercept !== false;
  toastToggle.checked = res.mediaToast !== false;
});
autoToggle.onchange = () => chrome.storage.local.set({ autoIntercept: autoToggle.checked });
toastToggle.onchange = () => chrome.storage.local.set({ mediaToast: toastToggle.checked });

document.getElementById("openBtn").onclick = () => {
  fetch(`${KI}/api/focus`).catch(() => {
    feedbackEl.textContent = "Please launch Ki-Downloader on Windows.";
  });
};

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs && tabs[0];
  if (!tab || !tab.id || !tab.url || !tab.url.startsWith("http")) return;
  activeTabUrl = tab.url;

  chrome.tabs.sendMessage(tab.id, { type: "GET_PAGE_MEDIA" }, (resp) => {
    if (chrome.runtime.lastError || !resp || !resp.media || !resp.media.length) return;
    const first = resp.media[0];
    detectedMediaUrl = first.url;
    mediaBadge.textContent = `${first.badge} DETECTED`;
    mediaTitle.textContent = first.label || tab.title || first.url;
    mediaHero.classList.add("show");
  });
});

downloadMediaBtn.onclick = async () => {
  if (!detectedMediaUrl) return;
  downloadMediaBtn.textContent = "Sending...";
  try {
    const res = await fetch(`${KI}/api/add`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: detectedMediaUrl, referer: activeTabUrl, silent: false })
    });
    if (res.ok) {
      downloadMediaBtn.textContent = "Sent ✓";
      feedbackEl.textContent = "Added to Ki-Downloader!";
    } else {
      downloadMediaBtn.textContent = "Retry";
    }
  } catch {
    downloadMediaBtn.textContent = "Offline";
    feedbackEl.textContent = "Ki-Downloader is not running.";
  }
};

document.getElementById("grabBtn").onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return;
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const exts = /\.(zip|rar|7z|tar|gz|iso|exe|msi|apk|mp4|mkv|webm|mp3|flac|m4a|pdf)(\?.*)?$/i;
      const plat = /(youtube\.com\/(watch|shorts)|youtu\.be\/|instagram\.com\/(reel|reels|p|tv)\/|soundcloud\.com\/[^/]+\/[^/]+|open\.spotify\.com\/(track|album|playlist)\/)/i;
      const set = new Set();
      if (plat.test(location.href)) set.add(location.href);
      document.querySelectorAll("a[href], video source[src], audio source[src], video[src], audio[src]").forEach((el) => {
        const u = el.href || el.src;
        if (!u || !u.startsWith("http") || u.startsWith("blob:")) return;
        if (exts.test(u) || plat.test(u)) set.add(u);
      });
      return Array.from(set);
    }
  });
  const links = (results && results[0] && results[0].result) || [];
  if (!links.length && detectedMediaUrl) links.push(detectedMediaUrl);
  let sent = 0;
  for (const url of links.slice(0, 25)) {
    try {
      const r = await fetch(`${KI}/api/add`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, referer: tab.url || "", silent: true })
      });
      if (r.ok) sent++;
    } catch {}
  }
  feedbackEl.textContent = links.length ? `Sent ${sent} link(s) to Ki-Downloader` : "No direct media/archive links found";
};
