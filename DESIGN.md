# DESIGN.md — UI/UX Specifications

## Design intent

🎙️ Recorder should feel like a small piece of dark recording hardware, not a dashboard or productivity suite. The interface is intentionally narrow, quiet, and sparse: one primary capture panel, status-aware controls, and no decorative navigation.

The product voice is direct and operational. It says what is happening, what the user must do, and what risk exists. It does not use marketing copy inside the app.

## Centralized design tokens

Defined in `styles.css` under `:root`.

### Color

- `--bg: #0c100e` — application background, near-black green.
- `--panel: #121815` — primary panel surface.
- `--panel-raised: #17201c` — upper surface in the panel gradient.
- `--text: #edf5ef` — primary text.
- `--muted: #9fafa4` — secondary text and labels.
- `--dim: #7b8d80` — tertiary help text.
- `--line: #26332c` — low-contrast borders and separators.
- `--accent: #79d697` — interactive green, meter fill, primary action.
- `--accent-strong: #a3ebb7` — emphasized green for values and success.
- `--accent-ink: #07110a` — text on green actions.
- `--warning: #e0b967` — warning state.
- `--danger: #ef6d6d` — stop/destructive action.
- `--danger-strong: #ff8b8b` — error text and active recording indication.
- `--focus: #c7f4d2` — visible focus ring.
- `--meter-mic-start: #4ea76a` — low end of the microphone meter gradient.
- `--meter-tab-start: #719fbd` / `--meter-tab-end: #9bc9e7` — shared-source meter gradient.

### Typography

- UI font: system sans stack through `--font`.
- Numeric/changing values: monospace stack through `--mono`.
- Main heading: clamped 24–32 px, tight letter spacing, weight around 730.
- Labels: 13 px, muted, weight around 650.
- Timer, gain value, completion artifact names, and state pill use monospace/tabular numerals.

### Shape and depth

- Radius token: `--radius: 14px` for panels; controls use 8–10 px.
- Depth comes from one restrained panel gradient plus `--shadow`; avoid nested cards.
- Borders are thin, low contrast, and structural rather than decorative.

## Consolidated component catalog

### Application shell

- Location: `index.html`, `.page-shell`, `.topbar`.
- Composition: compact brand badge and wordmark at left, recording state pill at right, single-column content below.
- The badge is the authored green microphone SVG; the emoji belongs to the formal product name, not to the interface icon system.
- Constraint: no navigation menu or multi-panel dashboard in v1.

### State pill

- Location: `#statePill`.
- Variants derive from `data-state`: idle/preparing/prepared/recording/paused/saving/complete/error.
- Recording uses red; paused uses high-visibility amber; ready/saved use green; other states remain muted.
- Constraint: it reflects the orchestration state machine and must not be manually set independently of `state.phase`.

### Capture setup panel

- Location: main `.panel` in `index.html`.
- Contains title input, destination row, gain control, meters, capture actions, and status message.
- Constraint: this is the only primary control panel. Do not split the v1 flow into wizard pages.

### Buttons

- Location: `.button` in `styles.css`.
- Variants: `.primary`, `.secondary`, `.danger`, `.compact`.
- Primary green is for forward progress (`Start`, `Prepare another`).
- Secondary is for setup and non-destructive controls.
- Red is reserved for `Stop & save` and error/recording semantics.
- Constraint: disabled state must reduce opacity and remove clickability; hover movement is only 1 px.

### Destination selector

- Location: `.folder-line`.
- Shows remembered folder name, permission state, and concise destination help.
- `Choose folder`/`Change folder` is always visible when not recording; `Authorize folder` appears only when permission is required.
- Constraint: folder controls must be disabled during an active capture session.

### Audio meters

- Location: `.meters`, `.meter-row`, `.meter-track`, `.meter-fill`.
- Two rows only in v1: microphone (`mic`, green) and shared source (`tab`, blue-green).
- Semantic contract: track uses `role="meter"`, min 0, max 100, and `aria-valuenow` synchronized with the visual width.
- Constraint: meters must be visible before recording so missing tab audio can be detected before committing.

### Status message

- Location: `#statusMessage`, `role="status"`.
- Types through `data-type`: info, success, warning, error.
- Constraint: only one active operational message. Do not stack toast notifications in v1.

### Recovery panel

- Location: `#recoveryPanel`.
- Appears only when interrupted sessions contain recoverable chunks.
- Rows use title, timestamp, chunk count, byte count, and one `Recover` action.
- Constraint: recovery is explicit; never export interrupted audio silently on page load.

### Completion panel

- Location: `#completePanel`.
- Shows final artifact name, byte size, and duration.
- Primary next action is `Prepare another`.
- Constraint: visible only after write verification succeeds.

### Document PiP control deck

- Location: generated by `src/pip.js`, styles in `styles.css` under `.pip-*`.
- Contains live dot, timer, state label, mic/tab meters, pause/resume, stop.
- The deck is always dark and compact. If the user resizes the window taller, meters remain compact and actions anchor to the bottom rather than stretching into large gaps.
- Constraint: opening the deck is a progressive enhancement. Main-window controls must remain authoritative and usable if PiP is unavailable or closed. During an active recording, a closed or unavailable deck must expose an `Open controls` action in the main window; reopening requires a fresh user gesture.

## State patterns

### Empty/setup state

The default state is not an error. It tells the user exactly what is missing: folder first, then source preparation.

### Permission-needed state

A remembered folder without current permission is normal. The UI must offer a click-triggered `Authorize folder` action rather than attempting permission renewal on page load.

### Prepared state

The source is live but not recording. The primary action is `Start`; `Prepare capture` remains available as `Choose source again`.

### Recording/paused/saving states

During capture, destructive setup changes are disabled. `Stop & save` is always visible. Paused is deliberately loud because an unnoticed pause can lose the meeting: the main status becomes a warning, the state pill turns amber, and the PiP deck uses an amber shell, uppercase state, and highlighted resume action. Saving has a distinct phase and must not be represented as completed until file verification passes.

### Error state

Errors are concise, actionable, and technical enough to diagnose. If audio is still recoverable, the UI must say so rather than implying total loss.

### Unsupported-browser state

The unsupported panel replaces the application and lists missing capabilities. It is informational, not a workaround promise.

## Accessibility criteria

- Every input has a visible label.
- Buttons use real `<button type="button">` elements.
- Status updates use `role="status"`.
- Meter visuals expose `role="meter"` and current values.
- Focus is always visible through the `--focus` outline.
- Color is not the only state signal: the state pill also uses text, and errors/warnings use copy.
- The layout must remain usable at 390 px width without horizontal scrolling.
- Respect reduced motion through the existing `prefers-reduced-motion` rule.

## Responsive behavior

- Desktop target width is approximately 760 px centered.
- Below 620 px, the heading/timer and destination rows stack; actions expand to use available width.
- Mobile layout is a fallback for inspection, not a supported recording target in v1.

## Copy rules

- Public interface and documentation are in English.
- Use short operational sentences.
- Do not claim zero data loss.
- Do not imply the screen/tab source can be remembered; browser security forbids it.
- The formal product name is 🎙️ Recorder.
