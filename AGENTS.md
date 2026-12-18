# AGENTS.md

## Documentation Consultation Matrix

- To understand product intent and non-goals: read `PRODUCT.md`.
- To understand architecture constraints before coding: read `ADR.md`.
- To preserve visual consistency before changing UI: read and update `DESIGN.md`.
- To validate business-rule impact before changing logic: read and regenerate `BEHAVIOR.md`.
- For bootstrap, deployment, privacy, and support questions: read `README.md`.

## Local Operational Constraints

- Keep the application static and backendless. Do not add a server, account system, analytics endpoint, or media upload path.
- v1 supports only current desktop Chrome/Edge. Do not spend effort on Firefox, Safari, or mobile parity.
- No runtime dependencies are currently required. Do not add dependencies without an ADR.
- Do not record directly to a File System Access writable as the only persistence layer. Durable chunks must exist locally before final export.
- Never claim a recording is saved before the final audio write has closed and byte verification has passed.
- Keep OpenRouter or any transcription provider out of v1. Adding one is a privacy-boundary change and requires explicit opt-in design.
- Keep artifacts deterministic: `.webm` audio plus schema-versioned `.json` sidecar.
- Keep the metadata timeline limited to events that affect or explain the artifact. Do not turn it into UI analytics or add tab titles to timeline events.
- Preserve the two-step user gesture flow: source selection/preflight first, recording start/PiP second.
- Do not weaken the Content Security Policy without an ADR.

## Verification

Run these before considering a code change complete:

```bash
npm test
npm run check
npm run behavior
```

When UI changes are made, also inspect the running page in Chrome at desktop and narrow/mobile widths. Browser capture APIs cannot be fully validated with unit tests; use real or instrumented browser checks for capture, pause, save, and recovery paths.

## Available Skills/Tools

- `context-organizer`: maintains the five root context documents and generates `BEHAVIOR.md` from green tests.
- `impeccable`: governs interface quality, accessibility, visual hierarchy, and responsive behavior.
- `browser-automation`: useful for verifying the static app in a real Chrome session.

## Repository Shape

- `index.html` — static shell and CSP.
- `styles.css` — design tokens, application UI, and PiP control styles.
- `src/main.js` — capture orchestration, state machine, persistence, save, and recovery.
- `src/idb.js` — IndexedDB journal and key-value persistence.
- `src/fs-access.js` — File System Access directory, artifact writing, collision handling, verification.
- `src/pip.js` — Document Picture-in-Picture control deck.
- `src/metadata.js` — schema-versioned sidecar generation.
- `src/utils.js` — pure naming, formatting, gain, and meter helpers.
- `tests/` — Node unit tests for pure behavior.
- `.github/workflows/pages.yml` — validation and GitHub Pages deployment.
