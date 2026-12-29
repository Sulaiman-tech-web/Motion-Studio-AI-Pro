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

// shortcut: files are never deleted, since undo or an exported project may still use them; add a media manager when storage use matters
export const saveMediaFile = async (file: Blob): Promise<string> => {
  const db = await openDb();
  const id = generateId() + generateId();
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
  return PREFIX + id;
};

export const loadMediaBlob = async (ref: string): Promise<Blob> => {
  if (!ref.startsWith(PREFIX)) return (await fetch(ref)).blob();
  const db = await openDb();
  try {
    return await new Promise<Blob>((resolve, reject) => {
      const req = db.transaction(STORE).objectStore(STORE).get(ref.slice(PREFIX.length));
      req.onsuccess = () =>
        req.result ? resolve(req.result) : reject(new Error('Media file is not stored in this browser.'));
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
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
