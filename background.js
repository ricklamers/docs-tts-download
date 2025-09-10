// Background service worker for Docs TTS Downloader (MV3)

chrome.runtime.onInstalled.addListener(() => {
  // no-op
});

// Per-tab captured bytes for fallback
const __latestCapturedByTab = new Map(); // tabId -> { bytes:ArrayBuffer, mime:string, ts:number }

function arrayBufferToBase64(arrBuf) {
  try {
    const bytes = new Uint8Array(arrBuf);
    const chunk = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunk) {
      const sub = bytes.subarray(i, i + chunk);
      binary += String.fromCharCode.apply(null, sub);
    }
    return btoa(binary);
  } catch (e) {
    return '';
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const reply = (ok, payload = {}) => {
    try {
      sendResponse({ ok, ...payload });
    } catch (e) {
      // ignored
    }
  };

  if (!message || typeof message !== 'object') return;

  if (message.type === 'downloadUrl') {
    const { url, filename, saveAs = true } = message;
    try {
      chrome.downloads.download({ url, filename, saveAs }, downloadId => {
        const err = chrome.runtime.lastError;
        if (err) return reply(false, { error: err.message });
        reply(true, { downloadId });
      });
    } catch (e) {
      reply(false, { error: e?.message || String(e) });
    }
    return true; // async
  }

  if (message.type === 'downloadBytes') {
    const { bytes, mimeType = 'audio/mpeg', filename, saveAs = true } = message;
    try {
      const base64 = arrayBufferToBase64(bytes);
      const url = `data:${mimeType};base64,${base64}`;
      chrome.downloads.download({ url, filename, saveAs }, downloadId => {
        const err = chrome.runtime.lastError;
        if (err) return reply(false, { error: err.message });
        reply(true, { downloadId });
      });
    } catch (e) {
      reply(false, { error: e?.message || String(e) });
    }
    return true; // async
  }

  if (message.type === 'storeCaptured') {
    try {
      const tabId = sender?.tab?.id;
      if (!tabId) return reply(false, { error: 'Missing tabId' });
      const { bytes, bufferBase64, mimeType = 'audio/mpeg' } = message;
      let arrBuf = bytes;
      if (!arrBuf && bufferBase64) {
        const bin = atob(bufferBase64);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        arrBuf = out.buffer;
      }
      if (!arrBuf) return reply(false, { error: 'No bytes to store' });
      __latestCapturedByTab.set(tabId, { bytes: arrBuf, mime: mimeType, ts: Date.now() });
      reply(true, { length: arrBuf.byteLength, mime: mimeType });
    } catch (e) {
      reply(false, { error: e?.message || String(e) });
    }
    return true;
  }

  if (message.type === 'downloadLatestCaptured') {
    const tabId = sender?.tab?.id;
    if (!tabId) return reply(false, { error: 'Missing tabId' });
    const entry = __latestCapturedByTab.get(tabId);
    if (!entry || !entry.bytes) return reply(false, { error: 'No captured audio available' });
    const { bytes, mime } = entry;
    const { filename, saveAs = true } = message;
    try {
      const base64 = arrayBufferToBase64(bytes);
      const url = `data:${mime || 'audio/mpeg'};base64,${base64}`;
      chrome.downloads.download({ url, filename, saveAs }, (downloadId) => {
        const err = chrome.runtime.lastError;
        if (err) return reply(false, { error: err.message });
        reply(true, { downloadId });
      });
    } catch (e) {
      reply(false, { error: e?.message || String(e) });
    }
    return true;
  }

  if (message.type === 'downloadFromBlobUrl') {
    const { blobUrl, mimeType = 'audio/mpeg', filename, saveAs = true } = message;
    const tabId = sender?.tab?.id;
    const frameId = sender?.frameId;
    if (!tabId || !blobUrl) {
      reply(false, { error: 'Missing tabId or blobUrl' });
      return;
    }
    (async () => {
      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId, frameIds: typeof frameId === 'number' ? [frameId] : undefined },
          world: 'MAIN',
          args: [blobUrl],
          func: async (url) => {
            const resp = await fetch(url);
            const buf = await resp.arrayBuffer();
            return buf;
          },
        });
        const arr = Array.isArray(results) ? results : [];
        const first = arr[0];
        const bytes = first && first.result;
        if (!bytes) throw new Error('Failed to read blob bytes');

        const base64 = (function(arrBuf){
          const bytes = new Uint8Array(arrBuf);
          const chunk = 0x8000;
          let binary = '';
          for (let i = 0; i < bytes.length; i += chunk) {
            const sub = bytes.subarray(i, i + chunk);
            binary += String.fromCharCode.apply(null, sub);
          }
          return btoa(binary);
        })(bytes);
        const url = `data:${mimeType};base64,${base64}`;
        chrome.downloads.download({ url, filename, saveAs }, (downloadId) => {
          const err = chrome.runtime.lastError;
          if (err) return reply(false, { error: err.message });
          reply(true, { downloadId });
        });
      } catch (e) {
        reply(false, { error: e?.message || String(e) });
      }
    })();
    return true; // async
  }

  if (message.type === 'installCreateObjectURLHook') {
    const tabId = sender?.tab?.id;
    const frameId = sender?.frameId;
    if (!tabId) {
      reply(false, { error: 'Missing tabId' });
      return;
    }
    (async () => {
      try {
        await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          world: 'MAIN',
          func: () => {
            try {
              if (window.__docsTtsDownloaderHookInstalled) return true;
              window.__docsTtsDownloaderHookInstalled = true;
              const CHANNEL = '__docsTtsDownloaderChannel_v1__';
              const origCreate = URL.createObjectURL.bind(URL);
              URL.createObjectURL = function(obj) {
                const url = origCreate(obj);
                try {
                  if (obj && typeof obj.type === 'string' && obj.type.indexOf('audio/') === 0 && typeof obj.arrayBuffer === 'function') {
                    obj.arrayBuffer().then((buf) => {
                      try {
                        window.postMessage({ __docsTtsDownloaderChannel: CHANNEL, url, mime: obj.type, buffer: buf }, '*', [buf]);
                      } catch (_) {
                        // ignore
                      }
                    }).catch(() => {});
                  }
                } catch (_) {}
                return url;
              };
              return true;
            } catch (_) {
              return false;
            }
          },
        });
        reply(true);
      } catch (e) {
        reply(false, { error: e?.message || String(e) });
      }
    })();
    return true; // async
  }

  if (message.type === 'installNetworkTap') {
    const tabId = sender?.tab?.id;
    const frameId = sender?.frameId;
    if (!tabId) {
      reply(false, { error: 'Missing tabId' });
      return;
    }
    (async () => {
      try {
        await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          world: 'MAIN',
          func: () => {
            try {
              if (window.__docsTtsDownloaderNetTapInstalled) return true;
              window.__docsTtsDownloaderNetTapInstalled = true;
              const CHANNEL = '__docsTtsDownloaderChannel_v1__';

              // Hook fetch to mirror audio responses without altering original semantics
              if (window.fetch) {
                const origFetch = window.fetch.bind(window);
                window.fetch = (...args) => {
                  return origFetch(...args).then((res) => {
                    try {
                      const ct = (res && res.headers && res.headers.get && res.headers.get('content-type')) || '';
                      const reqUrl = (typeof args[0] === 'string') ? args[0] : (args[0] && args[0].url);
                      const looksLikeTts = (reqUrl && /\/tts(\?|$)/.test(String(reqUrl))) || (ct && ct.indexOf('audio/') === 0);
                      if (looksLikeTts && res && res.clone) {
                        res.clone().arrayBuffer().then((buf) => {
                          try {
                            window.postMessage({ __docsTtsDownloaderChannel: CHANNEL, url: reqUrl || '', mime: ct || 'audio/mpeg', buffer: buf }, '*', [buf]);
                          } catch (_) {}
                        }).catch(() => {});
                      }
                    } catch (_) {}
                    return res;
                  });
                };
              }

              // Hook XMLHttpRequest to mirror TTS responses that are json-wrapped with base64 audio
              (function () {
                const origOpen = XMLHttpRequest.prototype.open;
                const origSend = XMLHttpRequest.prototype.send;
                XMLHttpRequest.prototype.open = function(method, url) {
                  try { this.__docsTtsDownloaderUrl = String(url || ''); } catch (_) {}
                  return origOpen.apply(this, arguments);
                };
                XMLHttpRequest.prototype.send = function(body) {
                  try {
                    const url = this.__docsTtsDownloaderUrl || '';
                    const looksLikeTts = /\/(tts|s3web\/prod\/streaming\/channel)/.test(url);
                    if (looksLikeTts) {
                      this.addEventListener('loadend', function () {
                        try {
                          const ct = (this.getResponseHeader && (this.getResponseHeader('content-type') || this.getResponseHeader('Content-Type'))) || '';
                          const text = (typeof this.response === 'string') ? this.response : (this.responseText || '');
                          // Attempt to extract base64 payload from Docs TTS reply pattern
                          // Example: ["generate_tts_response",null,"<base64>",1,"audio/mpeg"]
                          let matchedBase64 = null;
                          let mime = 'audio/mpeg';
                          if (text) {
                            const m = text.match(/\[\s*\"generate_tts_response\"\s*,\s*null\s*,\s*\"([A-Za-z0-9+/=]+)\"\s*,\s*\d+\s*,\s*\"([^\"]+)\"\s*\]/);
                            if (m) { matchedBase64 = m[1]; mime = m[2] || mime; }
                          }
                          if (!matchedBase64 && ct && ct.indexOf('audio/') === 0 && this.response) {
                            // If responseType was 'arraybuffer' or 'blob', try to get raw bytes
                            if (this.response instanceof ArrayBuffer) {
                              const buf = this.response;
                              window.postMessage({ __docsTtsDownloaderChannel: CHANNEL, url, mime: ct, buffer: buf }, '*', [buf]);
                              return;
                            }
                            if (this.response && this.response.arrayBuffer) {
                              this.response.arrayBuffer().then((buf) => {
                                window.postMessage({ __docsTtsDownloaderChannel: CHANNEL, url, mime: ct, buffer: buf }, '*', [buf]);
                              }).catch(() => {});
                              return;
                            }
                          }
                          if (matchedBase64) {
                            const bin = atob(matchedBase64);
                            const bytes = new Uint8Array(bin.length);
                            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                            const buf = bytes.buffer;
                            window.postMessage({ __docsTtsDownloaderChannel: CHANNEL, url, mime, buffer: buf }, '*', [buf]);
                          }
                        } catch (_) {}
                      });
                    }
                  } catch (_) {}
                  return origSend.apply(this, arguments);
                };
              })();

              return true;
            } catch (_) {
              return false;
            }
          },
        });
        reply(true);
      } catch (e) {
        reply(false, { error: e?.message || String(e) });
      }
    })();
    return true; // async
  }

});


