// =========================================================================
//  legacy.js — lectura de los proyectos que la versión anterior de AeroTeX
//  guardaba en el navegador (IndexedDB «aerotex»).
//
//  AeroTeX ya no guarda proyectos en el navegador: este módulo solo sirve
//  para recuperarlos, abrirlos y guardarlos en Google Drive. Nunca crea la
//  base de datos si no existe.
// =========================================================================

const DB_NAME = 'aerotex';

function openExisting() {
  return new Promise((resolve) => {
    let req;
    try { req = indexedDB.open(DB_NAME); } catch (e) { return resolve(null); }
    // Si la base no existía, se cancela la creación
    req.onupgradeneeded = () => { try { req.transaction.abort(); } catch (e) { /* nada */ } };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
}

const reqP = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

async function withDb(fn) {
  if (!('indexedDB' in window)) return null;
  if (indexedDB.databases) {
    try {
      const list = await indexedDB.databases();
      if (!list.some(d => d.name === DB_NAME)) return null;
    } catch (e) { /* seguir con open */ }
  }
  const db = await openExisting();
  if (!db) return null;
  try {
    if (!db.objectStoreNames.contains('projects') || !db.objectStoreNames.contains('files')) return null;
    return await fn(db);
  } finally { db.close(); }
}

/** Proyectos guardados por la versión anterior: [{id, name, updated, files}] */
export async function legacyProjects() {
  try {
    const r = await withDb(async (db) => {
      const tx = db.transaction(['projects', 'files']);
      const projects = await reqP(tx.objectStore('projects').getAll());
      const idx = tx.objectStore('files').index('byProject');
      for (const p of projects) p.files = await reqP(idx.count(p.id));
      return projects;
    });
    return (r || []).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  } catch (e) { return []; }
}

/** Carga un proyecto antiguo: { project, files:[{path, kind, content}] } */
export async function legacyLoad(id) {
  return withDb(async (db) => {
    const tx = db.transaction(['projects', 'files']);
    const project = await reqP(tx.objectStore('projects').get(id));
    const files = await reqP(tx.objectStore('files').index('byProject').getAll(id));
    return project ? { project, files: files.map(f => ({ path: f.path, kind: f.kind, content: f.content })) } : null;
  });
}

/** Borra del navegador todas las copias de la versión anterior. */
export function legacyDeleteAll() {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    } catch (e) { resolve(); }
  });
}
