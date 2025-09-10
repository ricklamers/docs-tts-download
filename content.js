(function () {
  const EXTENSION_TAG = 'docs-tts-downloader';

  function generateFilename(options) {
    const { defaultName = 'google-docs-tts', mime = 'audio/mpeg' } = options || {};
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const datePart = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const timePart = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const baseTitle = (document.title || defaultName)
      .replace(/[\\/:*?"<>|]/g, '')
      .slice(0, 80)
      .trim() || defaultName;
    const ext = mime === 'audio/mpeg' ? 'mp3' : (mime.split('/')[1] || 'bin');
    return `${baseTitle}.${datePart}-${timePart}.${ext}`;
  }

  function makeButton() {
    const btn = document.createElement('div');
    btn.className = 'docs-gm3-icon-button docs-gm3-button';
    btn.setAttribute('role', 'button');
    btn.setAttribute('tabindex', '0');
    btn.setAttribute('aria-label', 'Download audio');
    btn.setAttribute(`data-${EXTENSION_TAG}`, '1');
    btn.title = 'Download audio';
    btn.style.userSelect = 'none';
    btn.style.display = 'inline-flex';
    btn.style.alignItems = 'center';
    btn.style.justifyContent = 'center';
    btn.style.cursor = 'pointer';
    btn.style.width = '28px';
    btn.style.height = '28px';
    btn.style.fontSize = '16px';
    btn.style.lineHeight = '28px';
    btn.textContent = '⬇️';
    return btn;
  }

  function findPaletteContainers(root) {
    return Array.from((root || document).querySelectorAll('.docs-palette.kixAudioPlayerPalette'));
  }

  function findAudioInfo(palette) {
    const view = palette.querySelector('.kixAudioPlayerView [data-media-url]');
    if (!view) return null;
    const url = view.getAttribute('data-media-url');
    const mime = view.getAttribute('data-media-source-type') || 'audio/mpeg';
    return { url, mime };
  }

  function alreadyHasButton(palette) {
    return !!palette.querySelector(`[data-${EXTENSION_TAG}="1"]`);
  }

  // Removed direct anchor download to avoid ERR_FILE_NOT_FOUND on blob: URLs

  // Removed page inline script injection to satisfy page CSP

  // No MediaRecorder fallback; rely on captured bytes via hooks/CDP
  function getCachedAudioFor(url) {
    const cache = window.__docsTtsDownloaderCache;
    if (!cache) return null;
    if (url && cache.has(url)) return cache.get(url);
    if (cache.has('__latest__')) return cache.get('__latest__');
    let newest = null;
    for (const value of cache.values()) {
      if (!value) continue;
      if (!newest || (value.ts && value.ts > (newest.ts || 0))) newest = value;
    }
    return newest;
  }

  function ensureBufferFromBase64(entry) {
    if (!entry) return entry;
    if (!entry.buffer && entry.bufferBase64) {
      try {
        const bin = atob(entry.bufferBase64);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        entry.buffer = out.buffer;
      } catch (_) {}
    }
    return entry;
  }

  function downloadBytesInPage(bytes, mime, filename) {
    try {
      const blob = new Blob([bytes], { type: mime || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { try { URL.revokeObjectURL(url); a.remove(); } catch (_) {} }, 400);
      return true;
    } catch (_) {
      return false;
    }
  }

  function setButtonEnabled(btn, enabled) {
    try {
      btn.setAttribute('aria-disabled', enabled ? 'false' : 'true');
      btn.style.opacity = enabled ? '1' : '0.5';
      btn.style.pointerEvents = enabled ? 'auto' : 'none';
    } catch (_) {}
  }

  function isSliderTimingReady(palette) {
    try {
      const cur = palette.querySelector('.kixAudioSliderCurrentTime');
      const max = palette.querySelector('.kixAudioSliderMaxTime');
      const asText = (el) => (el && (el.textContent || '').trim()) || '';
      const curT = asText(cur);
      const maxT = asText(max);
      const timeRe = /^\d+:\d{2}$/;
      const ready = timeRe.test(curT) && timeRe.test(maxT) && maxT !== '0:00';
      // Additional gate: ensure page-hook cache has at least one non-empty entry
      const cache = window.__docsTtsDownloaderCache;
      const hasBytes = !!(cache && Array.from(cache.values()).some(v => v && ((v.buffer && v.buffer.byteLength) || (typeof v.bufferBase64 === 'string' && v.bufferBase64.length > 0))));
      return ready && hasBytes;
    } catch (_) {
      return false;
    }
  }

  function waitUntilPlayable(palette, timeoutMs = 5000) {
    return new Promise((resolve) => {
      const start = Date.now();
      const tick = () => {
        if (isSliderTimingReady(palette)) return resolve(true);
        if (Date.now() - start > timeoutMs) return resolve(false);
        setTimeout(tick, 150);
      };
      tick();
    });
  }

  function attemptAnchorDownload(url, filename) {
    return new Promise((resolve) => {
      try {
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.rel = 'noopener';
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { try { a.remove(); } catch (_) {} resolve(true); }, 200);
      } catch (_) { resolve(false); }
    });
  }

  function openInNewTab(url) {
    try { const w = window.open(url, '_blank', 'noopener'); return !!w; } catch (_) { return false; }
  }

  async function handleDownload(palette) {
    const info = findAudioInfo(palette);
    if (!info || !info.url) return;

    const filename = generateFilename({ mime: info.mime });

    // For blob: URLs, prefer cached bytes (from page hook). Fallbacks: latest-captured → open tab.
    if (info.url.startsWith('blob:')) {
      await waitUntilPlayable(palette, 4000);
      try {
        let cached = getCachedAudioFor(info.url);
        cached = ensureBufferFromBase64(cached);
        if (cached && cached.buffer && cached.buffer.byteLength) {
          const ok = downloadBytesInPage(cached.buffer, cached.mime || info.mime, filename);
          if (ok) return;
        }
      } catch (_) {}
      try {
        const resLatest = await new Promise((resolve) => {
          chrome.runtime.sendMessage({ type: 'downloadLatestCaptured', filename, saveAs: true }, resolve);
        });
        if (resLatest && resLatest.ok) return;
      } catch (_) {}
      // Final fallback: open native player tab where Download button works reliably
      openInNewTab(info.url);
      return;
    }

    // Use captured bytes if available (URL match, then latest)
    try {
      let cached = getCachedAudioFor(info.url);
      cached = ensureBufferFromBase64(cached);
      if (cached && cached.buffer) {
        const ok0 = downloadBytesInPage(cached.buffer, cached.mime || info.mime, filename);
        if (ok0) return;
      } else if (cached && cached.bufferBase64) {
        // Convert and download inline
        try {
          const bin = atob(cached.bufferBase64);
          const out = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
          const ok1 = downloadBytesInPage(out.buffer, cached.mime || info.mime, filename);
          if (ok1) return;
        } catch (_) {}
      }
    } catch (_) {}

    // If we have a blob URL, prefer native browser handling (works once audio has started)
    if (info.url.startsWith('blob:')) {
      await waitUntilPlayable(palette, 4000);
      // Open in a new tab so the native player shows a working Download button
      openInNewTab(info.url);
      return;
    }

    // Fallbacks via background (kept for non-blob URLs)
    try {
      const response = await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          { type: 'downloadFromBlobUrl', blobUrl: info.url, mimeType: info.mime, filename, saveAs: true },
          resolve
        );
      });
      if (!response || !response.ok) {
        const resLatest = await new Promise((resolve) => {
          chrome.runtime.sendMessage({ type: 'downloadLatestCaptured', filename, saveAs: true }, resolve);
        });
        if (!resLatest || !resLatest.ok) {
          await new Promise((resolve) => {
            chrome.runtime.sendMessage({ type: 'downloadFromLastTtsUrl', filename, saveAs: true }, resolve);
          });
        }
      }
    } catch (_) {}
  }

  function injectIntoPalette(palette) {
    if (alreadyHasButton(palette)) return;
    const button = makeButton();
    setButtonEnabled(button, false);
    button.addEventListener('click', () => handleDownload(palette));

    // Position next to the menu button if available
    const menuBtn = palette.querySelector('.kixAudioPlayerPaletteMenuButton');
    if (menuBtn && menuBtn.parentElement) {
      menuBtn.parentElement.insertBefore(button, menuBtn);
    } else {
      const header = palette.querySelector('.docs-palette-body') || palette;
      header.appendChild(button);
    }

    // Enable the button after playback has started
    const playBtn = palette.querySelector('.kixAudioSliderPlayButton');
    if (playBtn) {
      playBtn.addEventListener('click', async () => {
        const ok = await waitUntilPlayable(palette, 4000);
        if (ok) setButtonEnabled(button, true);
      });
    }
    // Also observe timing DOM for cases where audio is already loaded
    const timingObserver = new MutationObserver(() => {
      if (isSliderTimingReady(palette)) {
        setButtonEnabled(button, true);
        timingObserver.disconnect();
      }
    });
    timingObserver.observe(palette, { subtree: true, childList: true, characterData: true });
  }

  function scanAndInject(root) {
    findPaletteContainers(root || document).forEach(injectIntoPalette);
  }

  // Initial scan
  scanAndInject(document);

  // Request MAIN-world hook installation and listen for captured bytes
  (async () => {
    try {
      await new Promise((resolve) => {
        chrome.runtime.sendMessage({ type: 'installCreateObjectURLHook' }, resolve);
      });
      await new Promise((resolve) => {
        chrome.runtime.sendMessage({ type: 'installNetworkTap' }, resolve);
      });
      await new Promise((resolve) => {
        chrome.runtime.sendMessage({ type: 'cdpStartCapture' }, resolve);
      });
    } catch (_) {}

    const CHANNEL = '__docsTtsDownloaderChannel_v1__';
    window.addEventListener('message', (ev) => {
      const data = ev && ev.data;
      if (!data || data.__docsTtsDownloaderChannel !== CHANNEL) return;
      try {
        const { url, mime, buffer } = data;
        if (!url || !buffer) return;
        window.__docsTtsDownloaderCache = window.__docsTtsDownloaderCache || new Map();
        const now = Date.now();
        window.__docsTtsDownloaderCache.set(url, { buffer, mime, ts: now });
        window.__docsTtsDownloaderCache.set('__latest__', { buffer, mime, ts: now });
        try { console.debug('Docs TTS Downloader: cached from page hook', { url, mime, size: buffer?.byteLength }); } catch (_) {}
        // Persist in background for reliable fallback
        try {
          chrome.runtime.sendMessage({ type: 'storeCaptured', bytes: buffer, mimeType: mime || 'audio/mpeg' });
        } catch (_) {}
      } catch (_) {}
    }, false);

    chrome.runtime.onMessage.addListener((msg) => {
      try {
        if (msg && msg.__docsTtsDownloaderCaptured) {
          const { url, mime, buffer, bufferBase64 } = msg;
          window.__docsTtsDownloaderCache = window.__docsTtsDownloaderCache || new Map();
          const now = Date.now();
          let entry = { mime, ts: now };
          if (buffer) entry.buffer = buffer;
          if (bufferBase64) entry.bufferBase64 = bufferBase64;
          if (!entry.buffer && entry.bufferBase64) {
            try {
              const bin = atob(entry.bufferBase64);
              const out = new Uint8Array(bin.length);
              for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
              entry.buffer = out.buffer;
            } catch (_) {}
          }
          const hasBuffer = !!(entry.buffer && entry.buffer.byteLength);
          const hasBase64 = typeof entry.bufferBase64 === 'string' && entry.bufferBase64.length > 0;
          if (!hasBuffer && !hasBase64) {
            try { console.debug('Docs TTS Downloader: ignoring empty capture', { url, mime }); } catch (_) {}
            return;
          }
          if (url) {
            const prev = window.__docsTtsDownloaderCache.get(url);
            const prevHasBuffer = !!(prev && prev.buffer && prev.buffer.byteLength);
            // Do not overwrite a good entry with an empty/lesser one
            if (!(prevHasBuffer && !hasBuffer)) {
              window.__docsTtsDownloaderCache.set(url, entry);
            }
          }
          // Only update __latest__ when we actually have bytes/base64
          window.__docsTtsDownloaderCache.set('__latest__', entry);
          // Persist in background too (for latest-captured fallback)
          try {
            if (hasBuffer || hasBase64) {
              chrome.runtime.sendMessage({
                type: 'storeCaptured',
                bytes: hasBuffer ? entry.buffer : undefined,
                bufferBase64: hasBuffer ? undefined : entry.bufferBase64,
                mimeType: entry.mime || 'audio/mpeg',
              });
            }
          } catch (_) {}
          try { console.debug('Docs TTS Downloader: cached from CDP', { url, mime, size: entry.buffer?.byteLength }); } catch (_) {}
        }
      } catch (_) {}
    });

    // Expose debug helper
    try {
      Object.defineProperty(window, 'docsTtsDownloaderDump', {
        configurable: true,
        get() {
          const out = [];
          const cache = window.__docsTtsDownloaderCache;
          if (cache) {
            for (const [k, v] of cache.entries()) {
              out.push({ key: k, bytes: v && v.buffer && v.buffer.byteLength, base64Length: v && v.bufferBase64 && v.bufferBase64.length, mime: v && v.mime, ts: v && v.ts });
            }
          }
          return out;
        }
      });
    } catch (_) {}
  })();

  // Observe dynamic UI
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'childList') {
        m.addedNodes.forEach((node) => {
          if (!(node instanceof Element)) return;
          if (node.matches && node.matches('.docs-palette.kixAudioPlayerPalette')) {
            injectIntoPalette(node);
            return;
          }
          const palettes = node.querySelectorAll ? node.querySelectorAll('.docs-palette.kixAudioPlayerPalette') : [];
          palettes.forEach(injectIntoPalette);
        });
      }
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();


