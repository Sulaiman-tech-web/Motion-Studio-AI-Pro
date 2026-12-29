// Uploaded files live in IndexedDB; projects only hold an "idb:<id>" reference,
// so autosave stays far below the localStorage quota.
import { generateId } from './animation';

const PREFIX = 'idb:';
const STORE = 'files';

const openDb = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('motion_studio_media', 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const putFile = async (id: string, file: Blob) => {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(file, id);
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
};

// shortcut: files are never deleted, since undo or an exported project may still use them; add a media manager when storage use matters
export const saveMediaFile = async (file: Blob): Promise<string> => {
  const id = generateId() + generateId();
  await putFile(id, file);
  return PREFIX + id;
};

let loadRemoteMedia: ((id: string) => Promise<Blob>) | null = null;
export const setRemoteMediaLoader = (loader: (id: string) => Promise<Blob>) => {
  loadRemoteMedia = loader;
};

export const loadMediaBlob = async (ref: string): Promise<Blob> => {
  if (!ref.startsWith(PREFIX)) return (await fetch(ref)).blob();
  const id = ref.slice(PREFIX.length);
  const db = await openDb();
  let stored: Blob | undefined;
  try {
    stored = await new Promise((resolve, reject) => {
      const req = db.transaction(STORE).objectStore(STORE).get(id);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
  if (stored) return stored;
  if (!loadRemoteMedia) throw new Error('Media file is not stored in this browser.');
  const remote = await loadRemoteMedia(id);
  // Keep a local copy; without one (storage full) the file is just downloaded again next time
  await putFile(id, remote).catch((err) => console.warn('Media could not be cached:', err));
  return remote;
};

const urls = new Map<string, Promise<string>>();

export const resolveMediaUrl = (ref: string): Promise<string> => {
  if (!ref.startsWith(PREFIX)) return Promise.resolve(ref);
  let url = urls.get(ref);
  if (!url) {
    url = loadMediaBlob(ref).then((blob) => URL.createObjectURL(blob));
    url.catch(() => urls.delete(ref));
    urls.set(ref, url);
  }
  return url;
};
