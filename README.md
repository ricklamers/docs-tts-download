# Docs TTS Downloader (Chrome Extension)

Adds a Download button to the Google Docs TTS audio player so you can save the generated audio to a file.

## Install (Developer Mode)

1. Open Chrome and go to `chrome://extensions`.
2. Enable "Developer mode" (top-right).
3. Click "Load unpacked" and select this extension folder.
4. Open a Google Doc and use the TTS feature so the in-doc audio player appears.
5. Click the new Download button next to the audio player's menu to save the audio.

## Releases

- On every push to `main`, a GitHub Release is created automatically using the version from `manifest.json`.
- The release includes a zipped package of `background.js`, `content.js`, and `manifest.json` for manual installation.
- Download from the repo's Releases page and use "Load unpacked" if needed, or extract and drag into `chrome://extensions` in Developer mode.

## How it works

- Detects Google Docs TTS audio players and adds a download button (⬇️)
- Captures audio data when TTS is generated using page hooks
- Downloads audio files with auto-generated filenames based on document title and timestamp

## Permissions

- `scripting` - Required to capture audio data from Google Docs pages
- `https://docs.google.com/*` - Host permission to run on Google Docs

## Notes

- Audio must start playing before the download button becomes available
- Files are saved as MP3 with document name and timestamp
- If Google updates their TTS interface, the extension may need updates
