import test from 'node:test';
import assert from 'node:assert/strict';
import { uniqueFileBase, writeRecordingArtifacts } from '../src/fs-access.js';
import { buildMetadata } from '../src/metadata.js';

function memoryFileHandle(name) {
  const handle = {
    kind: 'file',
    name,
    data: new Blob(),
    async createWritable() {
      const parts = [];
      return {
        async write(part) {
          parts.push(part);
        },
        async close() {
          handle.data = new Blob(parts, { type: parts[0]?.type || '' });
        },
      };
    },
    async getFile() {
      return handle.data;
    },
  };
  return handle;
}

function memoryDirectory() {
  const files = new Map();
  return {
    files,
    async getFileHandle(name, { create = false } = {}) {
      if (!files.has(name) && create) files.set(name, memoryFileHandle(name));
      const handle = files.get(name);
      if (!handle) {
        const error = new Error('Not found');
        error.name = 'NotFoundError';
        throw error;
      }
      return handle;
    },
  };
}

function metadata(fileName, fileBytes) {
  return buildMetadata({
    sessionId: 'session-1',
    title: 'Weekly sync',
    startedAt: '2026-12-17T21:00:00.000Z',
    endedAt: '2026-12-17T21:30:00.000Z',
    durationMs: 1_800_000,
    fileName,
    fileBytes,
    mimeType: 'audio/webm;codecs=opus',
    bitrate: 32_000,
    capture: {},
    write: { status: 'pending' },
  });
}

test('Artifact writing', async (t) => {
  await t.test('MUST choose a collision-free recording filename when artifacts already exist', async () => {
    const directory = memoryDirectory();
    await directory.getFileHandle('meeting.webm', { create: true });
    assert.equal(await uniqueFileBase(directory, 'meeting', 'webm'), 'meeting-2');
  });

  await t.test('MUST mark metadata as completed only after verified artifact writing', async () => {
    const directory = memoryDirectory();
    const audio = new Blob(['opus-data'], { type: 'audio/webm' });
    const result = await writeRecordingArtifacts(
      directory,
      'meeting',
      'webm',
      audio,
      metadata('meeting.webm', audio.size),
    );

    const metadataHandle = await directory.getFileHandle(result.metadataName);
    const sidecar = JSON.parse(await (await metadataHandle.getFile()).text());
    assert.equal(sidecar.write.status, 'completed');
    assert.equal(sidecar.write.verifiedBytes, audio.size);
    assert.equal(sidecar.audio.fileName, result.audioName);
  });


  await t.test('MUST preserve the verified audio result when metadata writing fails', async () => {
    const directory = memoryDirectory();
    const originalGetFileHandle = directory.getFileHandle.bind(directory);
    directory.getFileHandle = async (name, options) => {
      if (name.endsWith('.json')) {
        const error = new Error(options?.create ? 'Permission denied' : 'Not found');
        error.name = options?.create ? 'NotAllowedError' : 'NotFoundError';
        throw error;
      }
      return originalGetFileHandle(name, options);
    };

    const audio = new Blob(['opus-data'], { type: 'audio/webm' });
    await assert.rejects(
      writeRecordingArtifacts(directory, 'meeting', 'webm', audio, metadata('meeting.webm', audio.size)),
      (error) => {
        assert.equal(error.partialResult.audioName, 'meeting.webm');
        assert.equal(error.partialResult.bytes, audio.size);
        return true;
      },
    );
    const audioHandle = await directory.getFileHandle('meeting.webm');
    assert.equal((await audioHandle.getFile()).size, audio.size);
  });

  await t.test('MUST keep sidecar filenames aligned with collision-adjusted audio filenames', async () => {
    const directory = memoryDirectory();
    await directory.getFileHandle('meeting.webm', { create: true });
    const audio = new Blob(['opus-data'], { type: 'audio/webm' });
    const result = await writeRecordingArtifacts(
      directory,
      'meeting',
      'webm',
      audio,
      metadata('meeting.webm', audio.size),
    );

    assert.equal(result.audioName, 'meeting-2.webm');
    assert.equal(result.metadataName, 'meeting-2.json');
    assert.equal(result.metadata.audio.fileName, 'meeting-2.webm');
  });
});
