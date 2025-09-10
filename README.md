# Docs TTS Downloader (Chrome Extension)

Adds a Download button to the Google Docs TTS audio player so you can save the generated audio to a file.

## Install (Developer Mode)

1. Open Chrome and go to `chrome://extensions`.
2. Enable "Developer mode" (top-right).
3. Click "Load unpacked" and select this extension folder.
4. Open a Google Doc and use the TTS feature so the in-doc audio player appears.
5. Click the new Download button next to the audio player's menu to save the audio.

## How it works

- The content script detects the Docs audio player palette and injects a Download button.
- On click, it tries two strategies:
  - Directly trigger a download using the page's blob URL via an in-page anchor.
  - Fallback: fetch the blob bytes (via an injected page script if needed) and send them to the background service worker, which saves using the `downloads` API.

## Permissions

- `downloads` to save files.
- Host access to `https://docs.google.com/*` to run on Google Docs pages.

## Notes

- Filenames are derived from the document title and include a timestamp.
- If Google changes the audio player's DOM structure or attributes, adjust selectors in `content.js`.
