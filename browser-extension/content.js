(() => {
  if (window.__kiMediaDetectorInstalled) return;
  window.__kiMediaDetectorInstalled = true;

  const HOST_ID = "ki-downloader-media-toast-host";
  const dismissedUrls = new Set();
  let hideTimer = null;
  let currentUrl = "";
  let toastEnabled = true;

  chrome.storage.local.get({ mediaToast: true }, (res) => {
    toastEnabled = res.mediaToast !== false;
  });
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.mediaToast) {
      toastEnabled = changes.mediaToast.newValue !== false;
      if (!toastEnabled) removeToast();
    }
  });

  function detectPlatform(url) {
    try {
      const u = new URL(url);
      const h = u.hostname.toLowerCase();
      if (h.includes("youtube.com") || h === "youtu.be") {
        if (u.pathname.startsWith("/watch") || u.pathname.startsWith("/shorts/") || h === "youtu.be") {
          return { name: "YouTube", color: "#FF3B30", kind: "video" };
        }
      }
      if (h.includes("instagram.com")) {
        if (u.pathname.includes("/reel") || u.pathname.includes("/p/") || u.pathname.includes("/tv/") || u.pathname.includes("/stories/")) {
          return { name: "Instagram", color: "#E1306C", kind: "video" };
        }
      }
      if (h.includes("soundcloud.com")) {
        const parts = u.pathname.split("/").filter(Boolean);
        if (parts.length >= 2) return { name: "SoundCloud", color: "#FF5500", kind: "audio" };
      }
      if (h.includes("open.spotify.com")) {
        if (u.pathname.startsWith("/track/") || u.pathname.startsWith("/album/") || u.pathname.startsWith("/playlist/")) {
          return { name: "Spotify", color: "#1DB954", kind: "audio" };
        }
      }
    } catch {}
    return null;
  }

  function getBestMediaInfo(mediaEl) {
    const pageUrl = location.href;
    const platform = detectPlatform(pageUrl);
    if (platform) {
      return {
        url: pageUrl,
        title: (document.title || platform.name).replace(/\s*[-|•]\s*(YouTube|Instagram|SoundCloud|Spotify).*$/i, "").trim() || platform.name,
        badge: platform.name,
        accent: platform.color,
        kind: platform.kind
      };
    }

    if (mediaEl) {
      const src = mediaEl.currentSrc || mediaEl.src || "";
      if (src && src.startsWith("http") && !src.startsWith("blob:")) {
        const isAudio = mediaEl.tagName === "AUDIO";
        let name = "";
        try {
          name = decodeURIComponent(new URL(src).pathname.split("/").pop() || "");
        } catch {}
        return {
          url: src,
          title: name || document.title || (isAudio ? "Audio Stream" : "Video Stream"),
          badge: isAudio ? "Audio" : "Video",
          accent: "#0A84FF",
          kind: isAudio ? "audio" : "video"
        };
      }
    }
    return null;
  }

  function removeToast() {
    clearTimeout(hideTimer);
    const existing = document.getElementById(HOST_ID);
    if (existing) existing.remove();
  }

  function showToast(info) {
    if (!toastEnabled || !info || !info.url) return;
    if (dismissedUrls.has(info.url)) return;
    if (currentUrl === info.url && document.getElementById(HOST_ID)) return;

    currentUrl = info.url;
    removeToast();

    const host = document.createElement("div");
    host.id = HOST_ID;
    host.style.cssText = "all:initial;position:fixed;bottom:22px;right:22px;z-index:2147483647;pointer-events:auto;";
    const shadow = host.attachShadow({ mode: "closed" });

    shadow.innerHTML = `
      <style>
        :host { all: initial; }
        .ki-pill {
          display: flex;
          align-items: center;
          gap: 11px;
          padding: 9px 10px 9px 12px;
          border-radius: 999px;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
          background: rgba(18, 18, 22, 0.78);
          color: #ffffff;
          border: 1px solid rgba(255, 255, 255, 0.16);
          box-shadow: 0 18px 44px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.22);
          backdrop-filter: blur(26px) saturate(185%);
          -webkit-backdrop-filter: blur(26px) saturate(185%);
          max-width: 370px;
          animation: kiSlideIn 0.34s cubic-bezier(0.22, 1, 0.36, 1) forwards;
          user-select: none;
        }
        @media (prefers-color-scheme: light) {
          .ki-pill {
            background: rgba(255, 255, 255, 0.84);
            color: #111114;
            border: 1px solid rgba(0, 0, 0, 0.09);
            box-shadow: 0 16px 38px rgba(15, 23, 42, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.9);
          }
          .ki-sub { color: #636366 !important; }
          .ki-close { color: #636366 !important; background: rgba(0,0,0,0.06) !important; }
          .ki-close:hover { background: rgba(0,0,0,0.12) !important; color: #111114 !important; }
        }
        @keyframes kiSlideIn {
          from { opacity: 0; transform: translateY(14px) scale(0.95); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .ki-dot-wrap {
          width: 32px; height: 32px; border-radius: 999px; flex-shrink: 0;
          display: flex; align-items: center; justify-content: center;
          background: ${info.accent}22; color: ${info.accent};
          border: 1px solid ${info.accent}44;
        }
        .ki-meta { min-width: 0; flex: 1; }
        .ki-title {
          font-size: 12.5px; font-weight: 600; line-height: 1.25;
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 170px;
        }
        .ki-sub {
          font-size: 11px; font-weight: 500; color: rgba(255, 255, 255, 0.65);
          margin-top: 1px; display: flex; align-items: center; gap: 5px;
        }
        .ki-dl {
          border: none; outline: none; cursor: pointer;
          display: inline-flex; align-items: center; gap: 5px;
          padding: 7px 13px; border-radius: 999px;
          background: #0A84FF; color: #fff;
          font-family: inherit; font-size: 12px; font-weight: 600;
          box-shadow: 0 4px 14px rgba(10, 132, 255, 0.35), inset 0 1px 0 rgba(255,255,255,0.3);
          transition: transform 0.14s ease, filter 0.14s ease;
          flex-shrink: 0;
        }
        .ki-dl:hover { filter: brightness(1.08); }
        .ki-dl:active { transform: scale(0.95); }
        .ki-dl.done { background: #30D158; box-shadow: 0 4px 14px rgba(48, 209, 88, 0.35); }
        .ki-dl.err { background: #FF453A; box-shadow: 0 4px 14px rgba(255, 69, 58, 0.35); }
        .ki-close {
          width: 24px; height: 24px; border-radius: 999px; border: none; cursor: pointer;
          display: inline-flex; align-items: center; justify-content: center;
          background: rgba(255, 255, 255, 0.1); color: rgba(255, 255, 255, 0.72);
          font-size: 13px; line-height: 1; flex-shrink: 0;
          transition: background 0.14s ease, color 0.14s ease;
        }
        .ki-close:hover { background: rgba(255, 255, 255, 0.2); color: #fff; }
      </style>
      <div class="ki-pill" id="pill">
        <div class="ki-dot-wrap">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 3v12m0 0l-4.5-4.5M12 15l4.5-4.5"/><path d="M5 19h14"/>
          </svg>
        </div>
        <div class="ki-meta">
          <div class="ki-title" title="${info.title.replace(/"/g, "&quot;")}">${info.title.replace(/</g, "&lt;")}</div>
          <div class="ki-sub">${info.badge} • Ki-Downloader</div>
        </div>
        <button class="ki-dl" id="dlBtn">Download</button>
        <button class="ki-close" id="closeBtn" title="Dismiss">×</button>
      </div>
    `;

    const pill = shadow.getElementById("pill");
    const dlBtn = shadow.getElementById("dlBtn");
    const closeBtn = shadow.getElementById("closeBtn");

    const scheduleHide = () => {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(removeToast, 14000);
    };
    pill.addEventListener("mouseenter", () => clearTimeout(hideTimer));
    pill.addEventListener("mouseleave", scheduleHide);
    scheduleHide();

    closeBtn.onclick = () => {
      dismissedUrls.add(info.url);
      removeToast();
    };

    dlBtn.onclick = () => {
      dlBtn.disabled = true;
      dlBtn.textContent = "Sending...";
      chrome.runtime.sendMessage({
        type: "KI_ADD_MEDIA",
        url: info.url,
        fileName: "",
        referer: location.href
      }, (resp) => {
        if (resp && resp.ok) {
          dlBtn.classList.add("done");
          dlBtn.textContent = "Sent ✓";
          setTimeout(removeToast, 1800);
        } else {
          dlBtn.classList.add("err");
          dlBtn.textContent = "App Offline";
          dlBtn.disabled = false;
        }
      });
    };

    (document.body || document.documentElement).appendChild(host);
  }

  document.addEventListener("play", (e) => {
    const target = e.target;
    if (target && (target.tagName === "VIDEO" || target.tagName === "AUDIO")) {
      const info = getBestMediaInfo(target);
      if (info) showToast(info);
    }
  }, true);

  function checkPlatformOnLoad() {
    const platform = detectPlatform(location.href);
    if (platform) {
      const info = getBestMediaInfo(null);
      if (info) showToast(info);
    }
  }

  let lastHref = location.href;
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      currentUrl = "";
      setTimeout(checkPlatformOnLoad, 700);
    }
  }, 1200);

  setTimeout(checkPlatformOnLoad, 1200);

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === "GET_PAGE_MEDIA") {
      const platform = detectPlatform(location.href);
      const media = [];
      if (platform) {
        media.push({ url: location.href, label: `${platform.name}: ${document.title}`, badge: platform.name });
      }
      document.querySelectorAll("video, audio").forEach((el) => {
        const src = el.currentSrc || el.src;
        if (src && src.startsWith("http") && !src.startsWith("blob:")) {
          media.push({ url: src, label: src.split("/").pop().split("?")[0] || el.tagName, badge: el.tagName === "AUDIO" ? "Audio" : "Video" });
        }
      });
      sendResponse({ media });
    }
  });
})();
