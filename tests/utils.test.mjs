import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dbToGain,
  fileTimestamp,
  formatBytes,
  formatDurationMs,
  recordingBaseName,
  slugify,
} from '../src/utils.js';

test('Naming', async (t) => {
  await t.test('MUST produce lowercase file-safe slugs from meeting titles', () => {
    assert.equal(slugify('Deployment review with Alex'), 'deployment-review-with-alex');
  });

  await t.test('MUST transliterate accents and remove unsafe punctuation from recording filenames', () => {
    assert.equal(slugify('Reunión: diseño & QA!'), 'reunion-diseno-qa');
  });

  await t.test('MUST use a stable fallback filename when the title has no usable characters', () => {
    assert.equal(slugify('!!!'), 'meeting');
  });

  await t.test('MUST include second-precision local time in recording filenames', () => {
    const date = new Date(2026, 11, 17, 21, 5, 9);
    assert.equal(fileTimestamp(date), '2026-12-17_21-05-09');
    assert.equal(recordingBaseName({ title: 'Weekly sync', date }), '2026-12-17_21-05-09_weekly-sync');
  });
});

test('Formatting', async (t) => {
  await t.test('MUST format short durations as minutes and zero-padded seconds', () => {
    assert.equal(formatDurationMs(65_000), '1:05');
  });

  await t.test('MUST format long durations with hours', () => {
    assert.equal(formatDurationMs(3_661_000), '1:01:01');
  });

  await t.test('MUST format byte sizes in human-readable units', () => {
    assert.equal(formatBytes(14.4 * 1024 * 1024), '14.4 MB');
  });

  await t.test('MUST convert microphone gain decibels to linear gain', () => {
    assert.equal(dbToGain(0), 1);
    assert.ok(Math.abs(dbToGain(20) - 10) < 0.000001);
  });
});
