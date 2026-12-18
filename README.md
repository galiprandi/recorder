# 🎙️ Recorder

You are about to join a meeting on a computer where installing software is inconvenient or impossible. Open `https://galiprandi.github.io/recorder/`, choose your recordings folder once, select the meeting tab or screen, and press **Start**. A small floating control stays out of the way while the meeting runs. When you press **Stop & save**, the audio and its metadata are written directly to your folder.

No account. No backend. No media upload.

## What it produces

Each recording is saved as a pair of local files:

```text
2026-12-17_21-55-02_weekly-product-review.webm
2026-12-17_21-55-02_weekly-product-review.json
```

- `.webm` — compressed Opus audio, mixing the microphone and shared tab/system audio.
- `.json` — schema-versioned capture metadata: timestamps, duration, file size, microphone state, shared-audio state, source labels exposed by the browser, an artifact event timeline, write verification, and recovery information when relevant.

The filename is timestamped to second precision and collision-safe. Chrome’s live WebM muxer may omit embedded container duration metadata; the sidecar duration is authoritative, while players typically infer the media duration by reading the stream.

Metadata schema v2 includes a `timeline` array for events that affect or explain the audio artifact: recording start, pause, resume, microphone gain changes, input/source loss, browser-reported surface configuration changes, and stop requests. Each event carries `at` (wall-clock time) and `mediaMs` (position in the exported audio, excluding pauses). Surface changes are best-effort because browsers do not guarantee a distinct tab-switch notification, and tab titles are not added to the timeline. In a recovery export, timeline entries beyond the last recoverable media position are omitted because they did not affect the exported artifact.

## How it works

1. **Choose a folder.** The first run asks for a destination using the File System Access API. The app remembers the folder handle in IndexedDB; the browser may still ask you to renew permission in a later session.
2. **Prepare the capture.** Select the meeting tab, window, or screen in the browser picker. Browser security does not allow this selection to be remembered or automated. For a browser meeting, choose its tab and enable tab audio. For a desktop meeting app on Windows, choose the screen and enable system audio.
3. **Check the meters.** The microphone and shared-audio meters show live input before recording starts. If the shared source has no audio track, the app says so before you commit. Microphone capture uses browser echo cancellation, noise suppression, and automatic gain control; the manual gain control is an additional trim, initially +9 dB for a fresh browser profile and then remembered locally.
4. **Start.** Controls detach into a Document Picture-in-Picture window when the browser supports it: elapsed time, live levels, pause/resume, and stop. If that floating window is closed, the main window offers **Open controls** during the active recording.
5. **Stop & save.** The app finalizes the local journal, writes the audio file, verifies its byte size, and writes the sidecar metadata.

During recording, audio chunks are journaled locally every few seconds. If the tab or browser closes unexpectedly, the next launch surfaces the interrupted session and can export the recoverable audio. Recovery is bounded, not magical: the final unflushed seconds may be absent.

## Browser support

Use a current desktop version of **Chrome or Edge** over HTTPS or localhost.

Firefox and Safari are intentionally unsupported in v1 because they do not expose equivalent tab/system audio capture and File System Access directory behavior. Mobile browsers are not a target.

## Privacy boundary

The v1 application is static and backendless. Recording, mixing, persistence, and export happen in the browser on the local machine. There is no application server and no media upload.

The folder permission, directory handle, recording journal, and session index remain in browser storage. Clearing site data removes the recovery journal and the remembered folder handle, but not files already written to the selected folder.

A future OpenRouter transcription feature would change this boundary only when explicitly invoked: sending audio for transcription would send that audio outside the device. It is not part of v1.

## Local development

No install step is required for the application itself.

```bash
# Serve locally (localhost is a secure context)
python3 -m http.server 4173

# Open
http://127.0.0.1:4173/
```

Validation commands:

```bash
npm test          # unit tests
npm run check     # JavaScript syntax checks
npm run behavior  # regenerate BEHAVIOR.md from passing tests
```

## Deployment

The app is a static site intended for GitHub Pages at `/recorder/`. All asset URLs are relative. `.github/workflows/pages.yml` validates the app and deploys the static assets with the official GitHub Pages actions when `main` changes.

## Explicit non-goals for v1

- Video recording or camera compositing
- Speaker identification or transcription
- Cloud sync, accounts, or server storage
- Cross-browser support beyond Chromium desktop
- Silent capture startup or remembered screen/window selection (forbidden by the platform)
- A guarantee of zero loss after a browser crash

## Roadmap candidates

These are deliberately not in v1:

- Optional, explicit OpenRouter transcription with a limited-scope key
- Richer library browsing inside the chosen folder
- Installable PWA polish and persistent folder permission UX
- Additional metadata entered before or after the meeting
- WebM container duration patching or browser-side remuxing
