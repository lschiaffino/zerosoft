/**
 * Lines e Inbox sin conexión: el archivo de un envío que espera la red (foto, video, documento, nota de voz,
 * sticker). La entrada de la cola (lib/optimistic-send.ts, `UnsentMedia.stored`) vive en localStorage, que no
 * guarda archivos; el archivo va acá, en IndexedDB, con el mismo clientId. Así sobrevive a recargar la página y lo
 * puede mandar cualquier pestaña del navegador cuando vuelve la conexión.
 *
 * Cada archivo lleva a la persona que lo mandó: otra que entre en el mismo navegador no lo lee. Todo se borra al
 * cerrar sesión (clearOfflineData en lib/offline-queue.ts). Client-safe; sin IndexedDB (modo privado viejo, tests de
 * servidor) cada función devuelve "no se pudo" y la cola sigue con lo que tiene en memoria.
 */

export const OUTBOX_FILES_DB = 'zs-outbox-files';
const STORE = 'files';

interface StoredFile {
  clientId: string;
  owner: string;
  blob: Blob;
  name: string;
  type: string;
  at: number;
}

function open(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(OUTBOX_FILES_DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'clientId' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | null, map: (r: unknown) => T, fallback: T): Promise<T> {
  const db = await open();
  if (!db) return fallback;
  return new Promise<T>((resolve) => {
    try {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      let out = fallback;
      if (req) req.onsuccess = () => (out = map(req.result));
      t.oncomplete = () => {
        db.close();
        resolve(out);
      };
      t.onerror = t.onabort = () => {
        db.close();
        resolve(fallback);
      };
    } catch {
      db.close();
      resolve(fallback);
    }
  });
}

/** Guarda el archivo de un envío en cola. false: no se pudo (sin IndexedDB, sin espacio): vive solo en esta pestaña. */
export function storeOutboxFile(clientId: string, owner: string, blob: Blob, name: string): Promise<boolean> {
  if (!owner) return Promise.resolve(false);
  const row: StoredFile = { clientId, owner, blob, name, type: blob.type, at: Date.now() };
  return tx('readwrite', (s) => s.put(row), () => true, false);
}

/** El archivo de un envío en cola, si es de esta persona. null si no está (se borró, o es de otra persona). */
export async function loadOutboxFile(clientId: string, owner: string): Promise<File | null> {
  const row = await tx<StoredFile | null>('readonly', (s) => s.get(clientId), (r) => (r as StoredFile | undefined) ?? null, null);
  if (!row || !owner || row.owner !== owner || !(row.blob instanceof Blob)) return null;
  return new File([row.blob], row.name || 'file', { type: row.type || row.blob.type });
}

/** Ya salió o se descartó: el archivo no hace falta más. */
export function dropOutboxFile(clientId: string): Promise<void> {
  return tx('readwrite', (s) => s.delete(clientId), () => undefined, undefined);
}
