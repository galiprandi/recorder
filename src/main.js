import {
  addChunk,
  allSessions,
  deleteChunks,
  getChunks,
  kvGet,
  kvSet,
  openRecorderDb,
  putSession,
} from './idb.js';
import {
  pickWritableDirectory,
  queryDirectoryPermission,
  requestDirectoryPermission,
  supportsFileSystemAccess,
  writeRecordingArtifacts,
} from './fs-access.js';
import { buildMetadata, timelineWithinDuration } from './metadata.js';
import { openControlDeck, supportsDocumentPiP } from './pip.js';
import {
  dbToGain,
  formatBytes,
  formatDurationMs,
  measureTimeDomainAnalyser,
  recordingBaseName,
} from './utils.js';

const AUDIO_BITRATE = 32_000;
const TIMESLICE_MS = 5_000;
const DEFAULT_MIC_GAIN_DB = 9;
const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
];

const state = {
  phase: 'idle',
  notice: null,
  noticeType: 'info',
  dirHandle: null,
  dirPermission: 'missing',
  capture: null,
  audio: null,
  recorder: null,
  session: null,
  writeChain: Promise.resolve(),
  chunkIndex: 0,
  startedMs: 0,
  pausedMs: 0,
  pauseStartedMs: 0,
  finalElapsedMs: null,
  meterTimer: null,
  clockTimer: null,
  deck: null,
  recoverySessions: [],
  lastSave: null,
  failedBlob: null,
  failedFileName: null,
  stopping: false,
};

const els = {};

function $(id) {
  return document.getElementById(id);
}

function collectElements() {
  for (const id of [
    'unsupported', 'unsupportedList', 'app', 'statePill', 'titleInput', 'folderName',
    'chooseFolder', 'authorizeFolder', 'micGain', 'micGainValue', 'meterMic', 'meterTab',
    'tabWarning', 'prepareCapture', 'startRecording', 'pauseRecording', 'stopRecording',
    'statusMessage', 'recoveryPanel', 'recoveryList', 'completePanel', 'completeSummary',
    'recordAnother', 'downloadBackup', 'pipNote', 'timerValue', 'destinationNote', 'openControls',
  ]) els[id] = $(id);
}

function isSupported() {
  return Boolean(
    window.isSecureContext &&
    navigator.mediaDevices?.getDisplayMedia &&
    navigator.mediaDevices?.getUserMedia &&
    window.MediaRecorder &&
    window.indexedDB &&
    supportsFileSystemAccess()
  );
}

function unsupportedReasons() {
  const checks = [
    ['secure context (HTTPS or localhost)', window.isSecureContext],
    ['screen/tab capture', Boolean(navigator.mediaDevices?.getDisplayMedia)],
    ['microphone capture', Boolean(navigator.mediaDevices?.getUserMedia)],
    ['MediaRecorder', Boolean(window.MediaRecorder)],
    ['IndexedDB', Boolean(window.indexedDB)],
    ['File System Access directory picker', supportsFileSystemAccess()],
  ];
  return checks.filter(([, ok]) => !ok).map(([name]) => name);
}

function setNotice(text, type = 'info') {
  state.notice = text;
  state.noticeType = type;
  render();
}

function clearNotice() {
  state.notice = null;
  render();
}

function setPhase(phase) {
  state.phase = phase;
  render();
}

function storageReady() {
  return Boolean(state.dirHandle && state.dirPermission === 'granted');
}

function currentElapsedMs(now = Date.now()) {
  if (state.finalElapsedMs !== null) return state.finalElapsedMs;
  if (!state.startedMs) return 0;
  const until = state.pauseStartedMs || now;
  return Math.max(0, until - state.startedMs - state.pausedMs);
}

function recordTimelineEvent(type, details = {}) {
  if (!state.session) return null;
  const event = {
    ...details,
    type,
    at: details.at || new Date().toISOString(),
    mediaMs: details.mediaMs ?? Math.round(currentElapsedMs()),
  };
  if (!Array.isArray(state.session.timeline)) state.session.timeline = [];
  state.session.timeline.push(event);
  void putSession(state.session).catch(() => {});
  return event;
}

function phaseLabel() {
  return {
    idle: 'Idle',
    preparing: 'Preparing',
    prepared: 'Ready',
    recording: 'Recording',
    paused: 'Paused',
    saving: 'Saving',
    complete: 'Saved',
    error: 'Error',
  }[state.phase] || 'Idle';
}

function render() {
  const inCaptureSession = ['recording', 'paused', 'saving'].includes(state.phase);
  const prepared = state.phase === 'prepared';
  const active = ['recording', 'paused'].includes(state.phase);

  els.statePill.textContent = phaseLabel();
  els.statePill.dataset.state = state.phase;

  els.folderName.textContent = state.dirHandle
    ? `${state.dirHandle.name}${state.dirPermission === 'granted' ? '' : ' · permission needed'}`
    : 'No folder selected';
  els.chooseFolder.textContent = state.dirHandle ? 'Change folder' : 'Choose folder';
  els.chooseFolder.disabled = inCaptureSession;
  els.authorizeFolder.hidden = state.dirPermission !== 'prompt' && state.dirPermission !== 'unknown';
  els.authorizeFolder.disabled = inCaptureSession;

  els.titleInput.disabled = inCaptureSession || state.phase === 'saving';
  els.prepareCapture.hidden = inCaptureSession || state.phase === 'complete';
  els.prepareCapture.disabled = !storageReady() || state.phase === 'preparing';
  els.prepareCapture.textContent = state.phase === 'preparing'
    ? 'Preparing…'
    : prepared ? 'Choose source again' : 'Prepare capture';

  els.startRecording.hidden = !prepared;
  els.startRecording.disabled = !prepared || !storageReady();
  els.pauseRecording.hidden = !active;
  els.pauseRecording.textContent = state.phase === 'paused' ? 'Resume' : 'Pause';
  const deckOpen = Boolean(state.deck?.window && !state.deck.window.closed);
  els.openControls.hidden = !active || deckOpen || !supportsDocumentPiP();
  els.stopRecording.hidden = !active;
  els.timerValue.textContent = formatDurationMs(currentElapsedMs());

  els.statusMessage.textContent = state.notice || defaultNotice();
  els.statusMessage.dataset.type = state.noticeType;
  els.tabWarning.hidden = !(state.capture && !state.capture.tabAudio);
  els.pipNote.hidden = !supportsDocumentPiP();
  els.destinationNote.textContent = storageReady()
    ? 'Files are written only after Stop & save finishes.'
    : 'Choose and authorize a local folder before recording.';

  els.completePanel.hidden = state.phase !== 'complete' || !state.lastSave;
  if (state.lastSave) {
    els.completeSummary.textContent = `${state.lastSave.audioName} · ${formatBytes(state.lastSave.bytes)} · ${formatDurationMs(state.lastSave.durationMs)}`;
  }
  els.downloadBackup.hidden = !state.failedBlob;
}

function defaultNotice() {
  if (state.phase === 'prepared') {
    return state.capture?.tabAudio
      ? 'Source and microphone are live. Check both meters, then start.'
      : 'Microphone is live, but the shared source did not provide audio.';
  }
  if (state.phase === 'recording') return 'Recording. Keep this tab open until saving finishes.';
  if (state.phase === 'paused') return 'Paused. The capture sources remain open.';
  if (state.phase === 'saving') return 'Finalizing chunks and writing files. Do not close this tab.';
  if (!state.dirHandle) return 'Choose the folder where recordings should be saved.';
  if (state.dirPermission === 'prompt') return 'Authorize the remembered folder once, then prepare the capture.';
  if (state.dirPermission === 'denied') return 'Folder permission was denied. Choose the folder again or allow access in browser settings.';
  return 'Open the meeting first, then prepare the capture.';
}

async function refreshDirectoryPermission() {
  if (!state.dirHandle) {
    state.dirPermission = 'missing';
    return;
  }
  try {
    state.dirPermission = await queryDirectoryPermission(state.dirHandle);
  } catch {
    state.dirPermission = 'unknown';
  }
}

async function chooseFolder() {
  try {
    const handle = await pickWritableDirectory();
    state.dirHandle = handle;
    await refreshDirectoryPermission();
    try {
      await kvSet('directoryHandle', handle);
    } catch {
      setNotice(`Destination set to ${handle.name}, but this browser could not remember it.`, 'warning');
      render();
      return;
    }
    setNotice(`Destination set to ${handle.name}.`, 'success');
  } catch (error) {
    if (error?.name !== 'AbortError') setNotice(`Could not choose the folder: ${error.message}`, 'error');
  }
  render();
}

async function authorizeFolder() {
  if (!state.dirHandle) return;
  try {
    state.dirPermission = await requestDirectoryPermission(state.dirHandle);
    if (state.dirPermission === 'granted') setNotice('Folder authorized.', 'success');
    else setNotice('The folder permission was not granted.', 'error');
  } catch (error) {
    setNotice(`Could not authorize the folder: ${error.message}`, 'error');
  }
  render();
}

function pickMimeType() {
  return MIME_CANDIDATES.find((candidate) => MediaRecorder.isTypeSupported(candidate)) || null;
}

function currentMicGainDb() {
  return Number(els.micGain.value || DEFAULT_MIC_GAIN_DB);
}

function updateMicGain() {
  const db = currentMicGainDb();
  els.micGainValue.textContent = `+${db} dB`;
  try {
    localStorage.setItem('recorder.micGainDb', String(db));
  } catch {
  }
  if (state.audio?.micGain) state.audio.micGain.gain.value = dbToGain(db);
  if (state.session?.capture) {
    const previousDb = state.session.capture.micGainDb;
    if (previousDb !== db && ['recording', 'paused'].includes(state.phase)) {
      recordTimelineEvent('mic-gain-changed', { fromDb: previousDb, toDb: db });
    }
    state.session.capture.micGainDb = db;
  }
}

function savedMicGainDb() {
  try {
    return Number(localStorage.getItem('recorder.micGainDb') || DEFAULT_MIC_GAIN_DB);
  } catch {
    return DEFAULT_MIC_GAIN_DB;
  }
}

async function buildAudioGraph(displayStream, micStream) {
  const context = new AudioContext();
  await context.resume().catch(() => {});

  const destination = context.createMediaStreamDestination();
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.25;
  limiter.connect(destination);

  const micAnalyser = context.createAnalyser();
  micAnalyser.fftSize = 512;
  micAnalyser.smoothingTimeConstant = 0.65;
  const micSource = context.createMediaStreamSource(micStream);
  const micGain = context.createGain();
  micGain.gain.value = dbToGain(currentMicGainDb());
  micSource.connect(micGain);
  micGain.connect(limiter);
  micGain.connect(micAnalyser);

  const tabAudioTracks = displayStream.getAudioTracks();
  const tabAnalyser = context.createAnalyser();
  tabAnalyser.fftSize = 512;
  tabAnalyser.smoothingTimeConstant = 0.65;
  let tabGain = null;
  if (tabAudioTracks.length) {
    const tabStream = new MediaStream(tabAudioTracks);
    const tabSource = context.createMediaStreamSource(tabStream);
    tabGain = context.createGain();
    tabGain.gain.value = 1;
    tabSource.connect(tabGain);
    tabGain.connect(limiter);
    tabGain.connect(tabAnalyser);
  }

  return {
    context,
    destination,
    limiter,
    micGain,
    micAnalyser,
    tabAnalyser,
    micBuffer: new Uint8Array(micAnalyser.fftSize),
    tabBuffer: new Uint8Array(tabAnalyser.fftSize),
  };
}

function relevantAudioSettings(track) {
  const settings = track?.getSettings?.() || null;
  if (!settings) return null;
  const allowed = [
    'autoGainControl',
    'channelCount',
    'echoCancellation',
    'latency',
    'noiseSuppression',
    'sampleRate',
    'sampleSize',
  ];
  return Object.fromEntries(
    allowed
      .filter((key) => settings[key] !== undefined)
      .map((key) => [key, settings[key]])
  );
}

function captureInfo(displayStream, micStream) {
  const videoTrack = displayStream.getVideoTracks()[0] || null;
  const audioTrack = displayStream.getAudioTracks()[0] || null;
  const micTrack = micStream.getAudioTracks()[0] || null;
  const videoSettings = videoTrack?.getSettings?.() || {};
  return {
    displaySurface: videoSettings.displaySurface || null,
    surfaceLabel: audioTrack?.label || videoTrack?.label || null,
    tabAudio: Boolean(audioTrack),
    microphone: Boolean(micTrack),
    micLabel: micTrack?.label || null,
    micSettings: relevantAudioSettings(micTrack),
    userAgent: navigator.userAgent,
    platform: navigator.platform || null,
  };
}

async function prepareCapture() {
  if (!storageReady()) {
    setNotice('Choose and authorize the destination folder first.', 'error');
    return;
  }

  cleanupCapture();
  setPhase('preparing');
  clearNotice();

  let displayStream = null;
  let micStream = null;
  try {
    displayStream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 1, max: 1 } },
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      surfaceSwitching: 'include',
      systemAudio: 'include',
      windowAudio: 'system',
      selfBrowserSurface: 'exclude',
      monitorTypeSurfaces: 'include',
    });

    micStream = await navigator.mediaDevices.getUserMedia({
      video: false,
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    const audio = await buildAudioGraph(displayStream, micStream);
    state.audio = audio;
    state.capture = captureInfo(displayStream, micStream);
    state.capture.displayStream = displayStream;
    state.capture.micStream = micStream;

    const videoTrack = displayStream.getVideoTracks()[0];
    videoTrack?.addEventListener('ended', handleDisplaySourceEnded, { once: true });
    videoTrack?.addEventListener('configurationchange', handleSurfaceConfigurationChanged);
    displayStream.getAudioTracks()[0]?.addEventListener('ended', handleSharedAudioEnded, { once: true });
    micStream.getAudioTracks()[0]?.addEventListener('ended', handleMicrophoneEnded, { once: true });

    startMeterLoop();
    setPhase('prepared');
    setNotice(
      state.capture.tabAudio
        ? 'Source and microphone are live. Check both meters, then start.'
        : 'The source has no audio track. Start only if microphone-only is acceptable.',
      state.capture.tabAudio ? 'success' : 'warning'
    );
  } catch (error) {
    displayStream?.getTracks().forEach((track) => track.stop());
    micStream?.getTracks().forEach((track) => track.stop());
    cleanupCapture();
    setPhase('error');
    setNotice(humanCaptureError(error), 'error');
  }
}

function humanCaptureError(error) {
  if (error?.name === 'NotAllowedError') return 'Capture permission was denied or the source picker was cancelled.';
  if (error?.name === 'NotFoundError') return 'No microphone was found on this device.';
  if (error?.name === 'NotReadableError') return 'The microphone is busy or unavailable.';
  return `Could not prepare the capture: ${error?.message || error}`;
}

function startMeterLoop() {
  stopMeterLoop();
  state.meterTimer = window.setInterval(() => {
    if (!state.audio) return;
    const mic = measureTimeDomainAnalyser(state.audio.micAnalyser, state.audio.micBuffer);
    const tab = state.capture?.tabAudio
      ? measureTimeDomainAnalyser(state.audio.tabAnalyser, state.audio.tabBuffer)
      : 0;
    const micPercent = Math.round(mic * 100);
    const tabPercent = Math.round(tab * 100);
    els.meterMic.style.transform = `scaleX(${mic})`;
    els.meterTab.style.transform = `scaleX(${tab})`;
    els.meterMic.parentElement?.setAttribute('aria-valuenow', String(micPercent));
    els.meterTab.parentElement?.setAttribute('aria-valuenow', String(tabPercent));
    state.deck?.setLevels(mic, tab);
  }, 100);
}

function stopMeterLoop() {
  if (state.meterTimer) window.clearInterval(state.meterTimer);
  state.meterTimer = null;
}

function handleSharedAudioEnded() {
  if (!state.capture) return;
  recordTimelineEvent('shared-audio-ended');
  state.capture.tabAudio = false;
  const endedAt = new Date().toISOString();
  if (state.session?.capture) state.session.capture.tabAudioEndedAt = endedAt;
  setNotice(
    ['recording', 'paused'].includes(state.phase)
      ? 'Shared source audio ended. The recording is continuing with the remaining input.'
      : 'Shared source audio ended before recording started.',
    'warning'
  );
}

function handleMicrophoneEnded() {
  recordTimelineEvent('microphone-ended');
  setNotice('The microphone track ended. Check the input device.', 'error');
}

function handleSurfaceConfigurationChanged() {
  const videoTrack = state.capture?.displayStream?.getVideoTracks?.()[0];
  const settings = videoTrack?.getSettings?.() || {};
  if (settings.displaySurface && state.capture) {
    state.capture.displaySurface = settings.displaySurface;
    if (state.session?.capture) state.session.capture.displaySurface = settings.displaySurface;
  }
  recordTimelineEvent('surface-configuration-changed', {
    displaySurface: settings.displaySurface || state.capture?.displaySurface || null,
    detection: 'browser-event',
  });
}

function handleDisplaySourceEnded() {
  recordTimelineEvent('display-source-ended');
  if (['recording', 'paused'].includes(state.phase)) {
    setNotice('The shared source ended. Saving what was captured…', 'warning');
    void stopRecording('source-ended');
    return;
  }
  cleanupCapture();
  setPhase('idle');
  setNotice('The shared source ended before recording started.', 'warning');
}

async function installControlDeck() {
  try {
    state.deck = await openControlDeck({ onClose: render });
    if (!state.deck) return;
    state.deck.pauseButton.addEventListener('click', togglePause);
    state.deck.stopButton.addEventListener('click', () => void stopRecording('user'));
    state.deck.setPaused(state.phase === 'paused');
    state.deck.setTime(formatDurationMs(currentElapsedMs()));
  } catch {
    state.deck = null;
  }
}

async function reopenControlDeck() {
  if (!['recording', 'paused'].includes(state.phase)) return;
  await installControlDeck();
  if (!state.deck) {
    setNotice('The floating controls could not be opened. The main controls remain available here.', 'warning');
  }
  render();
}

async function startRecording() {
  if (state.phase !== 'prepared' || !state.audio || !state.capture) return;
  if (!storageReady()) {
    setNotice('The destination folder is not authorized.', 'error');
    return;
  }

  const mimeType = pickMimeType();
  if (!mimeType) {
    setNotice('This browser cannot record WebM/Opus audio.', 'error');
    return;
  }

  try {
    await installControlDeck();

    const started = new Date();
    const title = els.titleInput.value.trim();
    state.session = {
      id: crypto.randomUUID(),
      status: 'recording',
      title,
      createdAt: started.toISOString(),
      mimeType,
      bitrate: AUDIO_BITRATE,
      timesliceMs: TIMESLICE_MS,
      chunkCount: 0,
      bytes: 0,
      elapsedMsAtLastChunk: 0,
      timeline: [],
      capture: {
        ...state.capture,
        displayStream: undefined,
        micStream: undefined,
        micGainDb: currentMicGainDb(),
      },
    };
    state.chunkIndex = 0;
    state.writeChain = Promise.resolve();
    state.startedMs = Date.now();
    state.pausedMs = 0;
    state.pauseStartedMs = 0;
    state.finalElapsedMs = null;
    state.failedBlob = null;
    state.failedFileName = null;
    state.stopping = false;
    await putSession(state.session);

    const recorder = new MediaRecorder(state.audio.destination.stream, {
      mimeType,
      audioBitsPerSecond: AUDIO_BITRATE,
    });
    state.recorder = recorder;

    recorder.ondataavailable = (event) => {
      if (!event.data?.size || !state.session) return;
      const index = state.chunkIndex;
      state.chunkIndex += 1;
      state.writeChain = state.writeChain
        .then(() => persistChunk(state.session.id, index, event.data))
        .catch((error) => {
          setNotice(`Local recovery journal failed: ${error.message}`, 'error');
        });
    };
    recorder.onerror = () => {
      setNotice('The browser recorder reported an error. Stop soon and verify the file.', 'error');
    };

    recorder.start(TIMESLICE_MS);
    recordTimelineEvent('recording-started', { mediaMs: 0 });
    state.clockTimer = window.setInterval(() => {
      els.timerValue.textContent = formatDurationMs(currentElapsedMs());
      state.deck?.setTime(formatDurationMs(currentElapsedMs()));
    }, 250);

    setPhase('recording');
    setNotice('Recording. Keep this tab open until saving finishes.', 'success');
  } catch (error) {
    setPhase('error');
    setNotice(`Could not start recording: ${error.message}`, 'error');
  }
}

async function persistChunk(sessionId, index, blob) {
  await addChunk(sessionId, index, blob);
  if (!state.session || state.session.id !== sessionId) return;
  state.session.chunkCount = index + 1;
  state.session.bytes = (state.session.bytes || 0) + blob.size;
  state.session.elapsedMsAtLastChunk = currentElapsedMs();
  await putSession(state.session);
}

function togglePause() {
  const recorder = state.recorder;
  if (!recorder) return;
  if (recorder.state === 'recording') {
    recorder.pause();
    state.pauseStartedMs = Date.now();
    recordTimelineEvent('recording-paused');
    setPhase('paused');
    setNotice('Paused. The capture sources remain open.', 'warning');
    state.deck?.setPaused(true);
    return;
  }
  if (recorder.state === 'paused') {
    const pauseMs = Math.max(0, Date.now() - state.pauseStartedMs);
    state.pausedMs += pauseMs;
    state.pauseStartedMs = 0;
    recorder.resume();
    recordTimelineEvent('recording-resumed', { pauseMs: Math.round(pauseMs) });
    setPhase('recording');
    setNotice('Recording. Keep this tab open until saving finishes.', 'success');
    state.deck?.setPaused(false);
  }
}

async function stopRecording(reason = 'user') {
  const recorder = state.recorder;
  if (!recorder || state.stopping) return;
  state.stopping = true;

  const stopNow = Date.now();
  if (state.pauseStartedMs) {
    state.pausedMs += stopNow - state.pauseStartedMs;
    state.pauseStartedMs = 0;
  }
  const durationMs = currentElapsedMs(stopNow);
  const endedAt = new Date(stopNow).toISOString();
  state.finalElapsedMs = durationMs;
  recordTimelineEvent('stop-requested', { at: endedAt, mediaMs: durationMs, reason });
  setPhase('saving');

  try {
    const stopped = new Promise((resolve) => {
      if (recorder.state === 'inactive') resolve();
      else recorder.addEventListener('stop', resolve, { once: true });
    });
    if (recorder.state !== 'inactive') recorder.stop();
    await stopped;
    await state.writeChain;

    const session = state.session;
    const chunks = session ? await getChunks(session.id) : [];
    if (!session || chunks.length === 0) throw new Error('No audio chunks were recorded');

    const capture = { ...session.capture };
    const blob = new Blob(chunks.map((chunk) => chunk.blob), { type: session.mimeType });
    const extension = session.mimeType.includes('mp4') ? 'm4a' : 'webm';
    const baseName = recordingBaseName({ title: session.title, date: new Date(session.createdAt) });

    state.failedBlob = blob;
    state.failedFileName = `${baseName}.${extension}`;

    session.status = 'finalizing';
    session.endedAt = endedAt;
    session.durationMs = durationMs;
    await putSession(session);

    const preliminaryMetadata = buildMetadata({
      sessionId: session.id,
      title: session.title,
      startedAt: session.createdAt,
      endedAt,
      durationMs,
      fileName: state.failedFileName,
      fileBytes: blob.size,
      mimeType: session.mimeType,
      bitrate: AUDIO_BITRATE,
      capture,
      write: { status: 'pending' },
      recovery: reason === 'source-ended' ? { recovered: false, stopReason: reason } : null,
      timeline: session.timeline,
    });

    const result = await writeRecordingArtifacts(
      state.dirHandle,
      baseName,
      extension,
      blob,
      preliminaryMetadata,
    );

    session.status = 'completed';
    session.savedFileName = result.audioName;
    session.savedBytes = result.bytes;
    await putSession(session);
    await deleteChunks(session.id).catch(() => {});

    state.lastSave = { ...result, durationMs };
    state.failedBlob = null;
    state.failedFileName = null;
    cleanupAfterCaptureSession();
    setPhase('complete');
    setNotice('Recording saved and verified.', 'success');
  } catch (error) {
    if (error.partialResult && state.session) {
      state.session.status = 'completed-with-metadata-error';
      state.session.savedFileName = error.partialResult.audioName;
      state.session.savedBytes = error.partialResult.bytes;
      state.session.metadataError = error.message;
      await putSession(state.session).catch(() => {});
      await deleteChunks(state.session.id).catch(() => {});
      state.lastSave = { ...error.partialResult, durationMs };
      state.failedBlob = null;
      state.failedFileName = null;
      cleanupAfterCaptureSession();
      setPhase('complete');
      setNotice(error.message, 'warning');
    } else {
      if (state.session) {
        state.session.status = 'save-failed';
        state.session.saveError = error.message;
        await putSession(state.session).catch(() => {});
      }
      cleanupAfterCaptureSession();
      setPhase('error');
      setNotice(`The recording could not be saved to the folder: ${error.message}. The local journal still has the audio.`, 'error');
    }
  } finally {
    state.stopping = false;
    render();
    await scanRecovery();
  }
}

function cleanupAfterCaptureSession() {
  if (state.clockTimer) window.clearInterval(state.clockTimer);
  state.clockTimer = null;
  state.recorder = null;
  state.startedMs = 0;
  state.pausedMs = 0;
  state.pauseStartedMs = 0;
  state.finalElapsedMs = null;
  state.deck?.close();
  state.deck = null;
  cleanupCapture();
}

function cleanupCapture() {
  stopMeterLoop();
  state.capture?.displayStream?.getTracks().forEach((track) => track.stop());
  state.capture?.micStream?.getTracks().forEach((track) => track.stop());
  state.audio?.context?.close().catch(() => {});
  state.capture = null;
  state.audio = null;
  els.meterMic.style.transform = 'scaleX(0)';
  els.meterTab.style.transform = 'scaleX(0)';
}

function resetForAnother() {
  cleanupAfterCaptureSession();
  state.session = null;
  state.lastSave = null;
  state.failedBlob = null;
  state.failedFileName = null;
  setPhase('idle');
  clearNotice();
}

async function scanRecovery() {
  try {
    const sessions = await allSessions();
    const incomplete = [];
    for (const session of sessions.sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
      const chunks = await getChunks(session.id);
      if (['recording', 'finalizing', 'save-failed'].includes(session.status)) {
        if (chunks.length) incomplete.push({ session, chunks });
      } else if (chunks.length && ['completed', 'completed-with-metadata-error', 'recovered'].includes(session.status)) {
        await deleteChunks(session.id).catch(() => {});
      }
    }
    state.recoverySessions = incomplete;
    renderRecovery();
  } catch {
    state.recoverySessions = [];
    renderRecovery();
  }
}

function renderRecovery() {
  els.recoveryList.replaceChildren();
  els.recoveryPanel.hidden = state.recoverySessions.length === 0;
  for (const entry of state.recoverySessions.slice(0, 4)) {
    const row = document.createElement('div');
    row.className = 'recovery-row';

    const text = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = entry.session.title || 'Untitled meeting';
    const detail = document.createElement('span');
    detail.textContent = `${new Date(entry.session.createdAt).toLocaleString()} · ${entry.chunks.length} chunks · ${formatBytes(entry.session.bytes || 0)}`;
    text.append(title, detail);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button secondary compact';
    button.textContent = 'Recover';
    button.addEventListener('click', () => void recoverSession(entry.session.id));

    row.append(text, button);
    els.recoveryList.appendChild(row);
  }
}

async function recoverSession(sessionId) {
  const entry = state.recoverySessions.find((item) => item.session.id === sessionId);
  if (!entry) return;
  if (!storageReady()) {
    setNotice('Authorize the destination folder before recovering audio.', 'error');
    return;
  }

  try {
    setNotice('Recovering interrupted recording…', 'info');
    const { session } = entry;
    const chunks = await getChunks(sessionId);
    const blob = new Blob(chunks.map((chunk) => chunk.blob), { type: session.mimeType });
    const extension = session.mimeType.includes('mp4') ? 'm4a' : 'webm';
    const baseName = recordingBaseName({ title: session.title, date: new Date(session.createdAt) });
    const endedAt = chunks.at(-1)?.createdAt || session.updatedAt || new Date().toISOString();
    const durationMs = session.elapsedMsAtLastChunk || Math.max(0, new Date(endedAt) - new Date(session.createdAt));

    const metadata = buildMetadata({
      sessionId: session.id,
      title: session.title,
      startedAt: session.createdAt,
      endedAt,
      durationMs,
      fileName: `${baseName}.${extension}`,
      fileBytes: blob.size,
      mimeType: session.mimeType,
      bitrate: session.bitrate || AUDIO_BITRATE,
      capture: session.capture,
      write: { status: 'pending' },
      timeline: timelineWithinDuration(session.timeline, durationMs),
      recovery: {
        recovered: true,
        originalStatus: session.status,
        chunks: chunks.length,
        contiguous: chunks.every((chunk, index) => chunk.index === index),
        recoveredAt: new Date().toISOString(),
      },
    });

    const result = await writeRecordingArtifacts(state.dirHandle, baseName, extension, blob, metadata);
    session.status = 'recovered';
    session.savedFileName = result.audioName;
    session.savedBytes = result.bytes;
    await putSession(session);
    await deleteChunks(sessionId).catch(() => {});

    state.lastSave = { ...result, durationMs };
    setPhase('complete');
    setNotice('Interrupted recording recovered and verified.', 'success');
    await scanRecovery();
  } catch (error) {
    setNotice(`Recovery failed: ${error.message}`, 'error');
  }
}

function downloadBackup() {
  if (!state.failedBlob) return;
  const url = URL.createObjectURL(state.failedBlob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = state.failedFileName || 'recorder-backup.webm';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
}

function bindEvents() {
  els.chooseFolder.addEventListener('click', () => void chooseFolder());
  els.authorizeFolder.addEventListener('click', () => void authorizeFolder());
  els.prepareCapture.addEventListener('click', () => void prepareCapture());
  els.startRecording.addEventListener('click', () => void startRecording());
  els.pauseRecording.addEventListener('click', togglePause);
  els.openControls.addEventListener('click', () => void reopenControlDeck());
  els.stopRecording.addEventListener('click', () => void stopRecording('user'));
  els.recordAnother.addEventListener('click', resetForAnother);
  els.downloadBackup.addEventListener('click', downloadBackup);
  els.micGain.addEventListener('input', updateMicGain);
}

async function init() {
  collectElements();
  bindEvents();

  const savedGain = savedMicGainDb();
  els.micGain.value = String(savedGain);
  updateMicGain();

  if (!isSupported()) {
    els.unsupported.hidden = false;
    els.app.hidden = true;
    for (const reason of unsupportedReasons()) {
      const item = document.createElement('li');
      item.textContent = reason;
      els.unsupportedList.appendChild(item);
    }
    return;
  }

  try {
    await openRecorderDb();
    navigator.storage?.persist?.().catch(() => {});
    state.dirHandle = await kvGet('directoryHandle');
    await refreshDirectoryPermission();
  } catch (error) {
    setNotice(`Local storage initialization failed: ${error.message}`, 'error');
  }

  render();
  await scanRecovery();
}

void init();
