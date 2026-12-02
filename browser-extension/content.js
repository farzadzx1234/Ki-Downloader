(() => {
  if (window.__kiMediaDetectorInstalled) return;
  window.__kiMediaDetectorInstalled = true;

  const HOST_ID = "ki-downloader-media-toast-host";
  const dismissedUrls = new Set();
  let hideTimer = null;
  let currentUrl = "";
  let currentAnchorEl = null;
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

  function findInstagramPostUrl(mediaEl) {
    if (!location.hostname.includes("instagram.com")) return null;
    if (detectPlatform(location.href)) return location.href;
    let node = mediaEl;
    for (let i = 0; i < 12 && node; i++) {
      if (node.querySelectorAll) {
        const link = node.querySelector('a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"], a[href*="/tv/"]');
        if (link && link.href) return link.href;
      }
      node = node.parentElement;
    }
    return location.href;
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
        kind: platform.kind,
        anchorEl: mediaEl || document.querySelector("video")
      };
    }

    if (mediaEl) {
      const src = mediaEl.currentSrc || mediaEl.src || "";
      const isAudio = mediaEl.tagName === "AUDIO";
      if (src && src.startsWith("http") && !src.startsWith("blob:")) {
        let name = "";
        try {
          name = decodeURIComponent(new URL(src).pathname.split("/").pop() || "");
        } catch {}
        return {
          url: src,
          title: name || document.title || (isAudio ? "Audio" : "Video"),
          badge: isAudio ? "Audio" : "Video",
          accent: "#0A84FF",
          kind: isAudio ? "audio" : "video",
          anchorEl: mediaEl
        };
      }

      if (src.startsWith("blob:") || mediaEl.readyState > 0 || !mediaEl.paused) {
        const igUrl = findInstagramPostUrl(mediaEl);
        if (igUrl) {
          return {
            url: igUrl,
            title: "Instagram Video",
            badge: "Instagram",
            accent: "#E1306C",
            kind: "video",
            anchorEl: mediaEl
          };
        }
        return {
          url: pageUrl,
          title: document.title || "Media Stream",
          badge: isAudio ? "Audio" : "Video",
          accent: "#0A84FF",
          kind: isAudio ? "audio" : "video",
          anchorEl: mediaEl
        };
      }
    }
    return null;
  }

  function removeToast() {
    clearTimeout(hideTimer);
    currentAnchorEl = null;
    const existing = document.getElementById(HOST_ID);
    if (existing) existing.remove();
  }

  function positionHost(host, anchorEl) {
    if (anchorEl && anchorEl.isConnected) {
      const r = anchorEl.getBoundingClientRect();
      if (r.width >= 160 && r.height >= 100 && r.bottom > 40 && r.top < window.innerHeight - 40) {
        const top = Math.max(12, Math.min(window.innerHeight - 54, r.top + 12));
        const left = Math.max(12, Math.min(window.innerWidth - 220, r.left + 12));
        host.style.top = `${Math.round(top)}px`;
        host.style.left = `${Math.round(left)}px`;
        host.style.bottom = "auto";
        host.style.right = "auto";
        return;
      }
    }
    host.style.top = "18px";
    host.style.left = "18px";
    host.style.bottom = "auto";
    host.style.right = "auto";
  }

  function showToast(info) {
    if (!toastEnabled || !info || !info.url) return;
    if (dismissedUrls.has(info.url)) return;
    if (currentUrl === info.url && document.getElementById(HOST_ID)) {
      if (info.anchorEl && info.anchorEl !== currentAnchorEl) {
        currentAnchorEl = info.anchorEl;
        positionHost(document.getElementById(HOST_ID), currentAnchorEl);
      }
      return;
    }

    currentUrl = info.url;
    removeToast();
    currentAnchorEl = info.anchorEl || null;

    const host = document.createElement("div");
    host.id = HOST_ID;
    host.style.cssText = "all:initial;position:fixed;z-index:2147483647;pointer-events:auto;";
    positionHost(host, currentAnchorEl);
    const shadow = host.attachShadow({ mode: "closed" });

    shadow.innerHTML = `
      <style>
        :host { all: initial; }
        .ki-pill {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 5px 7px 5px 9px;
          border-radius: 999px;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
          background: rgba(16, 18, 24, 0.56);
          color: rgba(255, 255, 255, 0.92);
          border: 1px solid rgba(255, 255, 255, 0.16);
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.2);
          backdrop-filter: blur(18px) saturate(165%);
          -webkit-backdrop-filter: blur(18px) saturate(165%);
          opacity: 0.72;
          transition: opacity 0.2s ease, transform 0.2s ease, background 0.2s ease;
          animation: kiFadeIn 0.28s cubic-bezier(0.22, 1, 0.36, 1) forwards;
          user-select: none;
        }
        .ki-pill:hover {
          opacity: 1;
          background: rgba(16, 18, 24, 0.86);
        }
        @media (prefers-color-scheme: light) {
          .ki-pill {
            background: rgba(255, 255, 255, 0.62);
            color: #111114;
            border: 1px solid rgba(0, 0, 0, 0.1);
            box-shadow: 0 8px 22px rgba(15, 23, 42, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.9);
          }
          .ki-pill:hover { background: rgba(255, 255, 255, 0.92); }
          .ki-close { color: #636366 !important; background: rgba(0,0,0,0.06) !important; }
        }
        @keyframes kiFadeIn {
          from { opacity: 0; transform: translateY(-6px) scale(0.95); }
          to { opacity: 0.72; transform: translateY(0) scale(1); }
        }
        .ki-dl {
          border: none; outline: none; cursor: pointer;
          display: inline-flex; align-items: center; gap: 6px;
          padding: 4px 10px; border-radius: 999px;
          background: rgba(10, 132, 255, 0.88); color: #fff;
          font-family: inherit; font-size: 11.5px; font-weight: 600;
          transition: transform 0.14s ease, background 0.14s ease;
        }
        .ki-dl:hover { background: #0A84FF; }
        .ki-dl:active { transform: scale(0.95); }
        .ki-dl.done { background: #30D158; }
        .ki-dl.err { background: #FF453A; }
        .ki-tag {
          font-size: 10.5px; font-weight: 600; opacity: 0.82;
          padding-right: 2px;
        }
        .ki-close {
          width: 20px; height: 20px; border-radius: 999px; border: none; cursor: pointer;
          display: inline-flex; align-items: center; justify-content: center;
          background: rgba(255, 255, 255, 0.12); color: rgba(255, 255, 255, 0.78);
          font-size: 12px; line-height: 1;
        }
        .ki-close:hover { background: rgba(255, 255, 255, 0.24); color: #fff; }
      </style>
      <div class="ki-pill" id="pill">
        <button class="ki-dl" id="dlBtn">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 3v12m0 0l-4.5-4.5M12 15l4.5-4.5"/><path d="M5 19h14"/>
          </svg>
          <span id="dlLabel">Download</span>
        </button>
        <span class="ki-tag">${info.badge}</span>
        <button class="ki-close" id="closeBtn" title="Dismiss">×</button>
      </div>
    `;

    const pill = shadow.getElementById("pill");
    const dlBtn = shadow.getElementById("dlBtn");
    const dlLabel = shadow.getElementById("dlLabel");
    const closeBtn = shadow.getElementById("closeBtn");

    const scheduleHide = () => {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(removeToast, 18000);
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
      dlLabel.textContent = "Sending...";
      chrome.runtime.sendMessage({
        type: "KI_ADD_MEDIA",
        url: info.url,
        fileName: "",
        referer: location.href
      }, (resp) => {
        if (resp && resp.ok) {
          dlBtn.classList.add("done");
          dlLabel.textContent = "Sent ✓";
          setTimeout(removeToast, 1800);
        } else {
          dlBtn.classList.add("err");
          dlLabel.textContent = "Offline";
          dlBtn.disabled = false;
        }
      });
    };

    (document.body || document.documentElement).appendChild(host);
  }

  function scanPlayingMedia() {
    if (!toastEnabled) return;
    const videos = Array.from(document.querySelectorAll("video, audio"));
    for (const el of videos) {
      const r = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 0, height: 0 };
      const isVisibleVideo = el.tagName === "VIDEO" && r.width >= 160 && r.height >= 100 && r.bottom > 40 && r.top < window.innerHeight - 40;
      if (!el.paused || isVisibleVideo) {
        const info = getBestMediaInfo(el);
        if (info) {
          showToast(info);
          return;
        }
      }
    }
    const platform = detectPlatform(location.href);
    if (platform) {
      const info = getBestMediaInfo(null);
      if (info) showToast(info);
    }
  }

  document.addEventListener("play", (e) => {
    const target = e.target;
    if (target && (target.tagName === "VIDEO" || target.tagName === "AUDIO")) {
      const info = getBestMediaInfo(target);
      if (info) showToast(info);
    }
  }, true);

  document.addEventListener("playing", (e) => {
    const target = e.target;
    if (target && (target.tagName === "VIDEO" || target.tagName === "AUDIO")) {
      const info = getBestMediaInfo(target);
      if (info) showToast(info);
    }
  }, true);

  window.addEventListener("scroll", () => {
    const host = document.getElementById(HOST_ID);
    if (host && currentAnchorEl) positionHost(host, currentAnchorEl);
  }, { passive: true });

  let lastHref = location.href;
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      currentUrl = "";
      setTimeout(scanPlayingMedia, 600);
    } else if (!document.getElementById(HOST_ID)) {
      scanPlayingMedia();
    }
  }, 1500);

  setTimeout(scanPlayingMedia, 1000);

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === "GET_PAGE_MEDIA") {
      const media = [];
      const seen = new Set();
      const platform = detectPlatform(location.href);
      if (platform) {
        seen.add(location.href);
        media.push({ url: location.href, label: document.title || platform.name, badge: platform.name });
      }
      document.querySelectorAll("video, audio").forEach((el) => {
        const info = getBestMediaInfo(el);
        if (info && info.url && !seen.has(info.url)) {
          seen.add(info.url);
          media.push({ url: info.url, label: info.title, badge: info.badge });
        }
      });
      sendResponse({ media });
    }
  });
})();
