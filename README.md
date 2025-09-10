# Docs TTS Downloader (Chrome Extension)

Adds a Download button to the Google Docs TTS audio player so you can save the generated audio to a file.

## Install (Developer Mode)

1. Open Chrome and go to `chrome://extensions`.
2. Enable "Developer mode" (top-right).
3. Click "Load unpacked" and select this extension folder.
4. Open a Google Doc and use the TTS feature so the in-doc audio player appears.
5. Click the new Download button next to the audio player's menu to save the audio.

## How it works

The extension uses a multi-layered approach to capture and download Google Docs TTS audio:

### 1. UI Integration
- Content script detects Google Docs audio player palettes (`.docs-palette.kixAudioPlayerPalette`)
- Injects a download button (⬇️) next to the audio player menu
- Button is enabled once audio playback starts and timing information is available

### 2. Audio Capture
The extension installs hooks in the page's main world to capture audio data:
- **URL.createObjectURL Hook**: Intercepts blob creation for audio objects and extracts their data
- **Network Tap**: Hooks `fetch()` and `XMLHttpRequest` to capture TTS API responses
  - Detects TTS requests by URL patterns (`/tts`, `/s3web/prod/streaming/channel`)
  - Extracts base64-encoded audio from JSON responses like `["generate_tts_response",null,"<base64>",1,"audio/mpeg"]`
- Captured audio is cached both in-page and in the background service worker

### 3. Download Strategies
When the download button is clicked, the extension tries multiple fallback strategies:

**For blob: URLs:**
1. Use cached audio data from page hooks (preferred)
2. Fallback to latest captured audio via background service worker
3. Final fallback: Open blob URL in new tab (native browser download works there)

**For other URLs:**
1. Use cached audio data if available
2. Background service worker fetches blob data via injected script
3. Convert to data URL and trigger Chrome downloads API

### 4. File Handling
- Filenames are auto-generated from document title + timestamp (e.g., `Document Name.2024-01-15-143022.mp3`)
- Supports multiple audio formats (detects MIME type from captured data)
- Downloads via Chrome's native downloads API with save dialog

## Permissions

- `scripting` - Required to inject hooks into Google Docs pages for audio capture
- Host access to `https://docs.google.com/*` - Allows the extension to run on Google Docs pages

Note: The extension does not require the `downloads` permission as it uses data URLs with Chrome's downloads API.

## Technical Notes

- **DOM Selectors**: Extension looks for `.docs-palette.kixAudioPlayerPalette` containers and `[data-media-url]` attributes
- **Audio Detection**: Captures audio via URL patterns (`/tts`, `/s3web/prod/streaming/channel`) and MIME types (`audio/*`)
- **Compatibility**: Works with Google Docs TTS feature - requires audio playback to start before download is available
- **Debugging**: Access `window.docsTtsDownloaderDump` in console to inspect cached audio data

If Google changes their TTS implementation or DOM structure, the selectors and URL patterns in `content.js` and `background.js` may need updates.
