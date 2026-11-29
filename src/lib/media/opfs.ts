// Origin Private File System: where recordings live. Large files stay out of
// IndexedDB, and the recorder can stream chunks to disk as it goes (step 5).

const DIR = 'takes';

export const opfsSupported = (): boolean =>
  typeof navigator !== 'undefined' && !!navigator.storage?.getDirectory;

async function dir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(DIR, { create: true });
}

export async function readMedia(name: string): Promise<File | null> {
  try {
    const h = await (await dir()).getFileHandle(name);
    return await h.getFile();
  } catch {
    return null;
  }
}

export async function writeMedia(name: string, data: Blob | Uint8Array): Promise<void> {
  const h = await (await dir()).getFileHandle(name, { create: true });
  const w = await h.createWritable();
  await w.write(data as FileSystemWriteChunkType);
  await w.close();
}

/** Open a file for streaming writes (used by the recorder). */
export async function openMediaWriter(name: string): Promise<FileSystemWritableFileStream> {
  const h = await (await dir()).getFileHandle(name, { create: true });
  return h.createWritable();
}

export async function deleteMedia(name: string): Promise<void> {
  try {
    await (await dir()).removeEntry(name);
  } catch {
    /* already gone */
  }
}

export async function listMedia(): Promise<string[]> {
  const names: string[] = [];
  // @ts-expect-error - async iteration of directory entries isn't in every TS DOM lib yet
  for await (const [name] of (await dir()).entries()) names.push(name);
  return names;
}
