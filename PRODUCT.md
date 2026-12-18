# PRODUCT.md

## Product truth

🎙️ Recorder is a personal, local-first meeting audio capture tool. It exists for one recurring scene: a meeting is about to start on a locked-down corporate computer, and the user needs a reliable audio artifact plus context metadata without installing software or running a local server.

## Confirmed brief

- Public URL target: `https://galiprandi.github.io/recorder/`.
- Static/backendless app; no account, no server, no media upload.
- Chrome/Edge desktop only in v1.
- Capture the meeting tab or screen audio plus the user's microphone as one small Opus audio file.
- Save directly into a user-chosen local folder through the File System Access API.
- Remember the folder, while accepting that browser permission may need renewal.
- Use Document Picture-in-Picture for compact recording controls and live audio meters.
- Minimal interface: only what is needed before, during, and immediately after recording.
- Persist chunks locally during capture so an interrupted session can be recovered.
- OpenRouter transcription is explicitly out of v1.

## User decisions

- Visual direction: dark, console-like, minimal.
- Formal product name: 🎙️ Recorder.
- Interface and public README language: English.

## Assumptions from the brief

- The main artifact is audio, not video. The display video track is requested only because browsers require it for shared/tab audio and is never recorded.
- `.webm + .json` is the core output contract.
- The sidecar should explain important capture interruptions and user actions through a privacy-conscious event timeline.
- Recording reliability and honest state reporting matter more than feature count.
- The product may be open sourced as a personal quality artifact.
