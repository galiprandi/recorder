export const METADATA_SCHEMA_VERSION = 2;
export const APP_NAME = '🎙️ Recorder';
export const APP_VERSION = '0.2.0';

export function timelineWithinDuration(timeline, durationMs) {
  if (!Array.isArray(timeline)) return [];
  const limit = Number(durationMs);
  if (!Number.isFinite(limit)) return timeline.map((event) => ({ ...event }));
  return timeline
    .filter((event) => !Number.isFinite(event?.mediaMs) || event.mediaMs <= limit)
    .map((event) => ({ ...event }));
}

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
  timeline = [],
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
    timeline: Array.isArray(timeline) ? timeline.map((event) => ({ ...event })) : [],
    recovery,
  };
}
