import type { ScanDoc } from "../models/Doc";

/**
 * Almacenamiento local (IndexedDB). Todo el acceso a datos pasa por aquí:
 * si algún día se agrega un backend, se sincroniza desde este archivo.
 */

const DB_NAME = "scanlibre";
const STORE = "docs";

let dbPromise: Promise<IDBDatabase> | null = null;
let pending: Promise<unknown> = Promise.resolve();

function open(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Encola una escritura para que las lecturas siguientes esperen a que termine. */
export function queueWrite<T>(fn: () => Promise<T>): Promise<T> {
  const next = pending.then(fn, fn);
  pending = next.catch(() => undefined);
  return next;
}

/** Registra una escritura que ya está en curso para que las lecturas esperen su fin. */
export function trackWrite<T>(promise: Promise<T>): Promise<T> {
  pending = pending.then(() => promise).catch(() => undefined);
  return promise;
}

export async function flushWrites(): Promise<void> {
  await pending;
}

export async function allDocs(): Promise<ScanDoc[]> {
  await flushWrites();
  const docs = await run<ScanDoc[]>("readonly", (s) => s.getAll());
  return docs.sort((a, b) => b.updated - a.updated);
}

export async function getDoc(id: string): Promise<ScanDoc | null> {
  await flushWrites();
  return (await run<ScanDoc | undefined>("readonly", (s) => s.get(id))) ?? null;
}

/** Escritura directa, sin pasar por la cola (para usar dentro de una escritura ya registrada con trackWrite). */
export async function putDocRaw(doc: ScanDoc): Promise<void> {
  doc.updated = Date.now();
  await run("readwrite", (s) => s.put(doc));
}

export function putDoc(doc: ScanDoc): Promise<void> {
  return queueWrite(() => putDocRaw(doc));
}

export function deleteDoc(id: string): Promise<void> {
  return queueWrite(async () => {
    await run("readwrite", (s) => s.delete(id));
  });
}

export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
