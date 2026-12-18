export function supportsDocumentPiP() {
  return 'documentPictureInPicture' in window;
}

export async function openControlDeck({ onClose } = {}) {
  if (!supportsDocumentPiP()) return null;

  const existing = window.documentPictureInPicture.window;
  if (existing) existing.close();

  const pipWindow = await window.documentPictureInPicture.requestWindow({
    width: 320,
    height: 116,
  });

  const style = pipWindow.document.createElement('link');
  style.rel = 'stylesheet';
  style.href = new URL('styles.css', window.location.href).href;
  pipWindow.document.head.appendChild(style);

  pipWindow.document.title = '🎙️ Recorder';
  pipWindow.document.body.className = 'pip-body';
  pipWindow.document.body.innerHTML = `
    <div class="pip-shell">
      <div class="pip-topline">
        <span class="live-dot" aria-hidden="true"></span>
        <span class="pip-time" data-pip-time>0:00</span>
        <span class="pip-state" data-pip-state>Recording</span>
      </div>
      <div class="pip-meters" aria-label="Audio levels">
        <span class="meter-label">MIC</span>
        <span class="meter-track"><span class="meter-fill mic" data-pip-mic></span></span>
        <span class="meter-label">TAB</span>
        <span class="meter-track"><span class="meter-fill tab" data-pip-tab></span></span>
      </div>
      <div class="pip-actions">
        <button type="button" class="button secondary compact" data-pip-pause>Pause</button>
        <button type="button" class="button danger compact" data-pip-stop>Stop</button>
      </div>
    </div>
  `;

  const deck = {
    window: pipWindow,
    pauseButton: pipWindow.document.querySelector('[data-pip-pause]'),
    stopButton: pipWindow.document.querySelector('[data-pip-stop]'),
    time: pipWindow.document.querySelector('[data-pip-time]'),
    state: pipWindow.document.querySelector('[data-pip-state]'),
    mic: pipWindow.document.querySelector('[data-pip-mic]'),
    tab: pipWindow.document.querySelector('[data-pip-tab]'),
    setTime(value) {
      if (!pipWindow.closed) this.time.textContent = value;
    },
    setPaused(paused) {
      if (pipWindow.closed) return;
      pipWindow.document.body.classList.toggle('is-paused', paused);
      pipWindow.document.title = paused ? 'Paused — 🎙️ Recorder' : '🎙️ Recorder';
      this.pauseButton.textContent = paused ? 'Resume' : 'Pause';
      this.state.textContent = paused ? 'Paused' : 'Recording';
    },
    setLevels(mic, tab) {
      if (pipWindow.closed) return;
      this.mic.style.transform = `scaleX(${mic})`;
      this.tab.style.transform = `scaleX(${tab})`;
    },
    close() {
      if (!pipWindow.closed) pipWindow.close();
    },
  };

  pipWindow.addEventListener('pagehide', () => {
    deck.window = null;
    onClose?.();
  });

  return deck;
}
