import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMetadata, METADATA_SCHEMA_VERSION } from '../src/metadata.js';

const input = {
  sessionId: 'session-1',
  title: 'Weekly sync',
  startedAt: '2026-12-17T21:00:00.000Z',
  endedAt: '2026-12-17T21:30:00.000Z',
  durationMs: 1_800_000,
  fileName: 'meeting.webm',
  fileBytes: 7_200_000,
  mimeType: 'audio/webm;codecs=opus',
  bitrate: 32_000,
  capture: {
    displaySurface: 'browser',
    surfaceLabel: 'Meet tab',
    tabAudio: true,
    microphone: true,
    micGainDb: 15,
  },
  write: {
    status: 'completed',
    verifiedBytes: 7_200_000,
    completedAt: '2026-12-17T21:30:02.000Z',
  },
};

test('Metadata', async (t) => {
  await t.test('MUST expose the schema version in every generated metadata document', () => {
    assert.equal(buildMetadata(input).schemaVersion, METADATA_SCHEMA_VERSION);
  });

  await t.test('MUST keep durationSec consistent with durationMs in generated metadata', () => {
    const metadata = buildMetadata(input);
    assert.equal(metadata.durationMs, 1_800_000);
    assert.equal(metadata.durationSec, 1800);
  });

  await t.test('MUST preserve whether tab audio and microphone were captured in generated metadata', () => {
    const metadata = buildMetadata(input);
    assert.equal(metadata.capture.tabAudio, true);
    assert.equal(metadata.capture.microphone, true);
  });

  await t.test('MUST include recovery metadata only when a session was recovered', () => {
    assert.equal(buildMetadata(input).recovery, null);
    const recovered = buildMetadata({ ...input, recovery: { recovered: true } });
    assert.equal(recovered.recovery.recovered, true);
  });
});
