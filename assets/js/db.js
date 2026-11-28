// =========================================================================
//  db.js — persistencia local en IndexedDB (todo queda en tu navegador).
//
//  Almacenes:
//    projects : { id, name, main, compiler, created, updated, openTabs, activePath }
//    files    : { projectId, path, kind: 'text'|'binary'|'folder', content, size, updated }
//               content = string (texto) | Blob (binario) | '' (carpeta)
// =========================================================================

const DB_NAME = 'aerotex';
const DB_VERSION = 1;

let dbPromise = null;
let memory = null; // respaldo en memoria si IndexedDB no está disponible

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('IndexedDB no disponible'));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('files')) {
        const s = db.createObjectStore('files', { keyPath: ['projectId', 'path'] });
        s.createIndex('byProject', 'projectId');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('La base de datos está bloqueada por otra pestaña.'));
  }).catch((err) => {
    console.warn('[AeroTeX] IndexedDB no disponible, se usa memoria temporal:', err);
    memory = { projects: new Map(), files: new Map() };
    return null;
  });
  return dbPromise;
}

function reqP(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transacción abortada'));
  });
}

const fkey = (projectId, path) => projectId + '\u0000' + path;

export const store = {
  get persistent() { return !memory; },

  async init() {
    await openDb();
    // Pedir almacenamiento persistente (evita que el navegador lo borre por espacio)
    try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) { /* opcional */ }
    return !memory;
  },

  // ------------------------------------------------------------ Proyectos
  async listProjects() {
    const db = await openDb();
    if (!db) return [...memory.projects.values()].sort((a, b) => b.updated - a.updated);
    const all = await reqP(db.transaction('projects').objectStore('projects').getAll());
    return all.sort((a, b) => b.updated - a.updated);
  },

  async getProject(id) {
    const db = await openDb();
    if (!db) return memory.projects.get(id) || null;
    return (await reqP(db.transaction('projects').objectStore('projects').get(id))) || null;
  },

  async putProject(p) {
    const db = await openDb();
    if (!db) { memory.projects.set(p.id, { ...p }); return; }
    const tx = db.transaction('projects', 'readwrite');
    tx.objectStore('projects').put(p);
    await txDone(tx);
  },

  async deleteProject(id) {
    const db = await openDb();
    if (!db) {
      memory.projects.delete(id);
      for (const k of [...memory.files.keys()]) if (k.startsWith(id + '\u0000')) memory.files.delete(k);
      return;
    }
    const tx = db.transaction(['projects', 'files'], 'readwrite');
    tx.objectStore('projects').delete(id);
    const idx = tx.objectStore('files').index('byProject');
    const keys = await reqP(idx.getAllKeys(id));
    for (const k of keys) tx.objectStore('files').delete(k);
    await txDone(tx);
  },

  // ------------------------------------------------------------ Archivos
  async listFiles(projectId) {
    const db = await openDb();
    if (!db) return [...memory.files.values()].filter(f => f.projectId === projectId);
    return reqP(db.transaction('files').objectStore('files').index('byProject').getAll(projectId));
  },

  async putFile(file) {
    const rec = { ...file, updated: Date.now() };
    const db = await openDb();
    if (!db) { memory.files.set(fkey(rec.projectId, rec.path), rec); return; }
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').put(rec);
    await txDone(tx);
  },

  async putFiles(files) {
    const db = await openDb();
    const now = Date.now();
    if (!db) { for (const f of files) memory.files.set(fkey(f.projectId, f.path), { ...f, updated: now }); return; }
    const tx = db.transaction('files', 'readwrite');
    const s = tx.objectStore('files');
    for (const f of files) s.put({ ...f, updated: now });
    await txDone(tx);
  },

  async deleteFiles(projectId, paths) {
    const db = await openDb();
    if (!db) { for (const p of paths) memory.files.delete(fkey(projectId, p)); return; }
    const tx = db.transaction('files', 'readwrite');
    const s = tx.objectStore('files');
    for (const p of paths) s.delete([projectId, p]);
    await txDone(tx);
  },

  /** Renombra/mueve en una sola transacción: [{from, to}] */
  async moveFiles(projectId, moves) {
    const db = await openDb();
    if (!db) {
      for (const { from, to } of moves) {
        const rec = memory.files.get(fkey(projectId, from));
        if (!rec) continue;
        memory.files.delete(fkey(projectId, from));
        memory.files.set(fkey(projectId, to), { ...rec, path: to, updated: Date.now() });
      }
      return;
    }
    const tx = db.transaction('files', 'readwrite');
    const s = tx.objectStore('files');
    for (const { from, to } of moves) {
      const rec = await reqP(s.get([projectId, from]));
      if (!rec) continue;
      s.delete([projectId, from]);
      s.put({ ...rec, path: to, updated: Date.now() });
    }
    await txDone(tx);
  },

  async usage() {
    try {
      if (navigator.storage && navigator.storage.estimate) return await navigator.storage.estimate();
    } catch (e) { /* opcional */ }
    return null;
  }
};

export function newId() {
  return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
