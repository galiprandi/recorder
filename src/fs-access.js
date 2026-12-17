export function supportsFileSystemAccess() {
  return typeof window.showDirectoryPicker === 'function';
}

export async function pickWritableDirectory() {
  return window.showDirectoryPicker({
    id: 'recorder-output',
    mode: 'readwrite',
    startIn: 'documents',
  });
}

export async function queryDirectoryPermission(handle) {
  if (!handle) return 'missing';
  if (typeof handle.queryPermission !== 'function') return 'unknown';
  return handle.queryPermission({ mode: 'readwrite' });
}

export async function requestDirectoryPermission(handle) {
  if (!handle) return 'missing';
  if (typeof handle.requestPermission !== 'function') return 'unknown';
  return handle.requestPermission({ mode: 'readwrite' });
}

async function fileExists(directoryHandle, fileName) {
  try {
    await directoryHandle.getFileHandle(fileName, { create: false });
    return true;
  } catch (error) {
    if (error?.name === 'NotFoundError') return false;
    throw error;
  }
}

export async function uniqueFileBase(directoryHandle, baseName, extension = 'webm') {
  if (!(await fileExists(directoryHandle, `${baseName}.${extension}`)) &&
      !(await fileExists(directoryHandle, `${baseName}.json`))) {
    return baseName;
  }
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${baseName}-${index}`;
    if (!(await fileExists(directoryHandle, `${candidate}.${extension}`)) &&
        !(await fileExists(directoryHandle, `${candidate}.json`))) {
      return candidate;
    }
  }
  throw new Error('Could not find an unused recording filename');
}

export async function writeBlobToFile(fileHandle, blob) {
  const writable = await fileHandle.createWritable();
  await writable.write(blob);
  await writable.close();
  return fileHandle.getFile();
}

export async function writeRecordingArtifacts(directoryHandle, baseName, extension, audioBlob, metadata) {
  const uniqueBase = await uniqueFileBase(directoryHandle, baseName, extension);
  const audioName = `${uniqueBase}.${extension}`;
  const audioHandle = await directoryHandle.getFileHandle(audioName, { create: true });
  const audioFile = await writeBlobToFile(audioHandle, audioBlob);
  if (audioFile.size !== audioBlob.size) {
    throw new Error(`Saved audio size mismatch: expected ${audioBlob.size}, got ${audioFile.size}`);
  }

  const finalMetadata = {
    ...metadata,
    audio: {
      ...metadata.audio,
      fileName: audioName,
      bytes: audioFile.size,
    },
    write: {
      ...metadata.write,
      status: 'completed',
      verifiedBytes: audioFile.size,
      completedAt: new Date().toISOString(),
    },
  };

  const partialResult = {
    baseName: uniqueBase,
    audioName,
    metadataName: `${uniqueBase}.json`,
    bytes: audioFile.size,
    metadata: finalMetadata,
  };

  try {
    const metadataHandle = await directoryHandle.getFileHandle(partialResult.metadataName, { create: true });
    const metadataBlob = new Blob([JSON.stringify(finalMetadata, null, 2)], { type: 'application/json' });
    const metadataFile = await writeBlobToFile(metadataHandle, metadataBlob);
    if (metadataFile.size !== metadataBlob.size) {
      throw new Error(`Saved metadata size mismatch: expected ${metadataBlob.size}, got ${metadataFile.size}`);
    }
  } catch (error) {
    const wrapped = new Error(`Audio was saved, but metadata writing failed: ${error.message}`);
    wrapped.cause = error;
    wrapped.partialResult = partialResult;
    throw wrapped;
  }

  return {
    ...partialResult,
    metadata: finalMetadata,
  };
}
