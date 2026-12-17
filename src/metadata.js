export const METADATA_SCHEMA_VERSION = 1;
export const APP_NAME = '🎙️ Recorder';
export const APP_VERSION = '0.1.0';

export function buildMetadata({
  sessionId,
  title,
  startedAt,
  endedAt,
  durationMs,
  fileName,
  fileBytes,
  mimeType,
  bitrate,
  capture,
  write,
  recovery = null,
}) {
  const duration = Math.max(0, Math.round(durationMs || 0));
  return {
    schemaVersion: METADATA_SCHEMA_VERSION,
    app: {
      name: APP_NAME,
      version: APP_VERSION,
      backendless: true,
    },
    id: sessionId,
    title: title || null,
    startedAt,
    endedAt,
    durationMs: duration,
    durationSec: Math.round(duration / 1000),
    audio: {
      fileName,
      bytes: fileBytes,
      mimeType,
      codec: mimeType.includes('opus') ? 'opus' : null,
      bitrate,
    },
    capture: {
      displaySurface: capture?.displaySurface || null,
      surfaceLabel: capture?.surfaceLabel || null,
      tabAudio: Boolean(capture?.tabAudio),
      tabAudioEndedAt: capture?.tabAudioEndedAt || null,
      microphone: Boolean(capture?.microphone),
      micLabel: capture?.micLabel || null,
      micSettings: capture?.micSettings || null,
      micGainDb: capture?.micGainDb ?? null,
      userAgent: capture?.userAgent || null,
      platform: capture?.platform || null,
    },
    write: {
      status: write?.status || 'completed',
      verifiedBytes: write?.verifiedBytes ?? fileBytes,
      completedAt: write?.completedAt || new Date().toISOString(),
    },
    recovery,
  };
}
