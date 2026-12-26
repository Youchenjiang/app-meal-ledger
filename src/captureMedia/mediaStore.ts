// Photo bytes on this device. localStorage holds only the queue entry (name,
// size, status), so without this a receipt photographed today is a file name
// after the next reload. Every call is best effort: a browser that refuses
// IndexedDB (private windows, storage full) falls back to keeping the photo for
// as long as the page is open, which is what the queue then reports.

const databaseName = "mealledger-media";
const storeName = "photos";
/** Long enough that a photo another tab just added is never mistaken for a leftover. */
const leftoverAfterMs = 24 * 60 * 60 * 1000;

type StoredPhoto = { id: string; blob: Blob; name: string; type: string; lastModified: number; storedAt: number };

function openDatabase(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

let database: Promise<IDBDatabase | null> | undefined;

async function withStore(mode: IDBTransactionMode, run: (store: IDBObjectStore) => void): Promise<boolean> {
  database ??= openDatabase();
  const opened = await database;
  if (!opened) return false;
  return new Promise((resolve) => {
    try {
      const transaction = opened.transaction(storeName, mode);
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () => resolve(false);
      transaction.onabort = () => resolve(false);
      run(transaction.objectStore(storeName));
    } catch {
      resolve(false);
    }
  });
}

/** Keeps the photos; false when this browser would not take them. */
export function storePhotos(photos: ReadonlyArray<{ id: string; file: File }>): Promise<boolean> {
  return withStore("readwrite", (store) => {
    for (const { id, file } of photos) {
      const entry: StoredPhoto = { id, blob: file, name: file.name, type: file.type, lastModified: file.lastModified, storedAt: Date.now() };
      store.put(entry);
    }
  });
}

/** Reads back the photos asked for, and lets go of old ones nothing refers to. */
export async function loadPhotos(ids: ReadonlySet<string>): Promise<Map<string, File>> {
  const found = new Map<string, File>();
  await withStore("readwrite", (store) => {
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const entry = cursor.value as StoredPhoto;
      if (ids.has(entry.id)) {
        found.set(entry.id, new File([entry.blob], entry.name, { type: entry.type, lastModified: entry.lastModified }));
      } else if (Date.now() - entry.storedAt > leftoverAfterMs) {
        cursor.delete();
      }
      cursor.continue();
    };
  });
  return found;
}

export async function deletePhotos(ids: Iterable<string>): Promise<void> {
  await withStore("readwrite", (store) => {
    for (const id of ids) store.delete(id);
  });
}
