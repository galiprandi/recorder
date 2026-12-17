# ADR.md

## ADR-001: Build as a static, backendless browser application

- Date: 2026-12-17
- Status: Accepted

### Context

The existing personal recorder depended on a local companion server. That server created friction before meetings and made the tool less portable. The desired workflow is to open a public URL and capture meeting audio without installing software or starting infrastructure.

### Decision

Build v1 as a static browser application deployable to GitHub Pages. Capture, mixing, local journaling, file export, and recovery run entirely client-side.

### Consequences

- (+) No server startup or local infrastructure is needed before a meeting.
- (+) The privacy boundary is easy to explain: no application backend receives media.
- (+) Deployment is simple static hosting.
- (−) The browser cannot access arbitrary local paths without explicit user permission.
- (−) Browser/platform limitations become product constraints.
- (−) Operating-system-level metadata such as the active foreground window cannot be captured.

## ADR-002: Optimize for audio artifacts, not screen recording

- Date: 2026-12-17
- Status: Accepted

### Context

The user needs meeting audio for later review and transcription workflows, not a video studio. Existing browser screen recorders are usually video-first and produce large artifacts.

### Decision

Record a single mixed audio stream as compressed Opus in `.webm`. Request a display video track only because browsers require it in order to expose shared tab/system audio; never record that video track. Write a schema-versioned `.json` sidecar next to each audio file.

### Consequences

- (+) Files remain small enough for long meetings.
- (+) The output contract is simple and pipeline-friendly.
- (+) Metadata can record capture truth such as whether tab audio existed.
- (−) The app is not suitable for users who need visual meeting recordings.
- (−) Browser support for audio capture through `getDisplayMedia` remains uneven outside Chromium.

## ADR-003: Journal chunks locally before final folder export

- Date: 2026-12-17
- Status: Accepted

### Context

File System Access writable streams generally commit their final contents only when closed. A crash during recording can therefore lose the active file if it is the only persistence mechanism. Meeting audio is important enough that total loss is unacceptable.

### Decision

Persist `MediaRecorder` chunks incrementally in IndexedDB during capture. On stop, assemble the chunks, write the final `.webm` and `.json` into the chosen folder, verify byte counts, and only then mark the session completed. Keep incomplete sessions available for explicit recovery.

### Consequences

- (+) A browser crash or accidental tab close usually preserves most of the meeting.
- (+) The UI can distinguish recording, interrupted, finalizing, completed, and failed states.
- (+) Recovery does not depend on the final file having been opened successfully.
- (−) Storage is duplicated during recording.
- (−) IndexedDB lifecycle and cleanup become correctness-sensitive.
- (−) The final unflushed seconds can still be lost.

## ADR-004: Restrict v1 to desktop Chrome/Edge

- Date: 2026-12-17
- Status: Accepted

### Context

The workflow depends on `getDisplayMedia` audio, the File System Access API, Document Picture-in-Picture, IndexedDB persistence, and consistent `MediaRecorder` behavior. Firefox and Safari do not currently offer equivalent coverage for the critical path.

### Decision

Support only current desktop Chrome and Edge in v1. Detect unsupported capabilities at startup and show an explicit unsupported-browser state.

### Consequences

- (+) The product can be small and honest instead of carrying broken fallbacks.
- (+) Testing can focus on realistic capture behavior.
- (+) Document PiP can be used as a progressive enhancement.
- (−) The tool is not cross-browser or mobile.
- (−) Users on non-Chromium browsers receive no partial recording experience.

## ADR-005: Split source selection and recording start into separate gestures

- Date: 2026-12-17
- Status: Accepted

### Context

Browser capture and Document Picture-in-Picture both depend on user activation. Combining display capture, PiP creation, audio graph construction, and recorder startup in one click makes permission behavior fragile and error handling unclear.

### Decision

Use a preflight `Prepare capture` gesture to acquire the display and microphone streams, build the audio graph, and expose live meters. Use a second `Start` gesture to open the PiP control deck and start `MediaRecorder`.

### Consequences

- (+) The user can detect missing tab audio before committing.
- (+) Permission failures are easier to attribute.
- (+) The PiP flow is more reliable.
- (−) Starting a recording requires two clicks after the page opens.
- (−) The browser still requires source selection every time; this cannot be reduced to zero interaction.

## ADR-006: Preserve verified audio even when sidecar writing fails

- Date: 2026-12-17
- Status: Accepted

### Context

The audio file and metadata sidecar cannot be written as a true filesystem transaction through the File System Access API. A metadata failure after a verified audio write could otherwise cause the application to treat the whole save as failed and later duplicate the audio through recovery.

### Decision

Treat verified audio as the primary artifact. If audio writing and byte verification succeed but metadata writing fails, mark the session as `completed-with-metadata-error`, keep the verified audio, surface a warning, and do not export a duplicate through recovery. Only failures before or during verified audio writing leave the session in the recovery path.

### Consequences

- (+) A sidecar failure cannot needlessly duplicate or jeopardize the primary meeting artifact.
- (+) Recovery semantics remain conservative and easier to reason about.
- (+) The UI tells the user exactly which part failed.
- (−) Some sessions can exist without a valid sidecar and may require manual metadata reconstruction.
- (−) Artifact consistency is best-effort rather than transactional.
