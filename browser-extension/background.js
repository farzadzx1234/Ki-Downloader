const KI_ENDPOINT = "http://127.0.0.1:45780";

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get({ autoIntercept: true, mediaToast: true }, (res) => {
    chrome.storage.local.set({
      autoIntercept: res.autoIntercept !== false,
      mediaToast: res.mediaToast !== false
    });
  });
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "send-to-ki",
      title: "Download with Ki-Downloader",
      contexts: ["link", "video", "audio", "page"]
    });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "send-to-ki") return;
  const targetUrl = info.linkUrl || info.srcUrl || (tab ? tab.url : "");
  if (!targetUrl || !targetUrl.startsWith("http")) return;
  await sendToKi(targetUrl, "", tab ? tab.url : "");
});

chrome.downloads.onCreated.addListener(async (item) => {
  if (!item || !item.url || !item.url.startsWith("http")) return;
  const cfg = await chrome.storage.local.get({ autoIntercept: true });
  if (!cfg.autoIntercept) return;

  try {
    const ping = await fetch(`${KI_ENDPOINT}/api/ping`);
    if (!ping.ok) return;
    await chrome.downloads.cancel(item.id);
    await chrome.downloads.erase({ id: item.id });
    await sendToKi(item.url, item.filename || "", item.referrer || "");
  } catch {
    // Ki-Downloader is not running; let browser continue normally
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;
  if (msg.type === "KI_ADD_MEDIA") {
    sendToKi(msg.url, msg.fileName || "", msg.referer || (sender.tab ? sender.tab.url : ""))
      .then((ok) => sendResponse({ ok }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (msg.type === "KI_PING") {
    fetch(`${KI_ENDPOINT}/api/ping`)
      .then((r) => r.json())
      .then((data) => sendResponse({ ok: !!(data && data.ok), data }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
});

async function sendToKi(url, fileName, referer) {
  try {
    const res = await fetch(`${KI_ENDPOINT}/api/add`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url,
        fileName: fileName || "",
        referer: referer || "",
        userAgent: navigator.userAgent,
        silent: false
      })
    });
    return res.ok;
  } catch {
    return false;
  }
}
