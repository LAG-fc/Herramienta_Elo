// =========================================================================
//  drive.js — guardado de proyectos en Google Drive.
//
//  · Inicio de sesión: Google Identity Services (OAuth 2.0, flujo de token
//    del navegador). El token vive solo en la memoria de la pestaña (≈ 1 h)
//    y nunca se guarda en disco.
//  · Permisos pedidos:
//      drive.file    → AeroTeX solo puede ver y modificar los archivos que
//                      creó o que vos elegiste en el selector de Google
//                      (Google Picker). No puede leer el resto de tu Drive.
//      drive.appdata → una carpeta oculta de tu Drive, exclusiva de AeroTeX,
//                      donde se guarda tu perfil (datos de Google Cloud y
//                      preferencias) para no volver a cargarlos en otra
//                      computadora. Es opcional: sin él todo funciona igual.
//  · API: Drive REST v3 directamente con fetch.
// =========================================================================

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SCOPE_APPDATA = 'https://www.googleapis.com/auth/drive.appdata';
const PROFILE_NAME = 'aerotex-perfil.json';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const GIS_SRC = 'https://accounts.google.com/gsi/client';
const GAPI_SRC = 'https://apis.google.com/js/api.js';

export const FOLDER_MIME = 'application/vnd.google-apps.folder';
export const ZIP_MIME = 'application/zip';
const FILE_FIELDS = 'id,name,mimeType,size,modifiedTime,headRevisionId,trashed,parents,webViewLink';
// Hasta este tamaño se sube en una sola solicitud; por encima, subida reanudable.
const MULTIPART_LIMIT = 4 * 1024 * 1024;
// Tipos que muestra el selector al abrir un proyecto
const PICK_MIMES = [ZIP_MIME, 'application/x-zip-compressed', 'application/x-zip', 'application/zip-compressed',
  'text/x-tex', 'application/x-tex', 'text/plain', 'application/octet-stream'].join(',');

export class DriveError extends Error {
  /** code: NOT_CONFIGURED | CANCELLED | POPUP | DENIED | AUTH | NETWORK | NOT_FOUND | FORBIDDEN | QUOTA | HTTP | NO_PICKER */
  constructor(message, { status = 0, code = 'HTTP', reason = '' } = {}) {
    super(message);
    this.name = 'DriveError';
    this.status = status;
    this.code = code;
    this.reason = reason;
  }
}

const cfg = { clientId: '', apiKey: '', appId: '', loginHint: '' };
let wantSync = true;     // pedir también drive.appdata (se desactiva si la persona no lo otorga)
let token = null;        // { value, expiresAt }
let user = null;         // { email, name }
let appdata = false;     // se otorgó el permiso de la carpeta oculta (perfil)
let tokenClient = null;
let tokenClientId = '';
let pendingToken = null; // { resolve, reject } de la solicitud de token en curso
const scripts = new Map();

// ------------------------------------------------------------------ Configuración
export function configure(c) {
  for (const k of Object.keys(cfg)) cfg[k] = String(c[k] ?? '').trim();
  if (cfg.clientId !== tokenClientId) { tokenClient = null; token = null; user = null; appdata = false; }
  const sync = c.sync !== false;
  if (sync !== wantSync) { wantSync = sync; tokenClient = null; }
}
export const isConfigured = () => /^[\w-]+\.apps\.googleusercontent\.com$/.test(cfg.clientId);
export const canPick = () => isConfigured() && !!cfg.apiKey && /^\d{6,}$/.test(cfg.appId);
export const hasToken = () => !!token && token.expiresAt - Date.now() > 60_000;
export const currentUser = () => user;
/** true si hay sesión y Google otorgó el permiso para guardar el perfil. */
export const canSync = () => hasToken() && appdata;

function loadScript(src) {
  if (!scripts.has(src)) {
    scripts.set(src, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        scripts.delete(src);
        s.remove();
        reject(new DriveError(`No se pudo cargar ${new URL(src).host}. Revisá la conexión a internet o si un bloqueador de anuncios lo impide.`, { code: 'NETWORK' }));
      };
      document.head.append(s);
    }));
  }
  return scripts.get(src);
}

/**
 * Precarga las librerías de Google para que la ventana de inicio de sesión abra
 * al instante. Con force se carga aunque falte el ID de cliente (pantalla de entrada).
 */
export function preload({ force = false } = {}) {
  if (!isConfigured() && !force) return;
  loadScript(GIS_SRC).catch(() => {});
  if (canPick()) loadScript(GAPI_SRC).catch(() => {});
}

// ------------------------------------------------------------------ Sesión
function getTokenClient() {
  if (tokenClient) return tokenClient;
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) throw new DriveError('No se pudo iniciar el inicio de sesión de Google.', { code: 'NETWORK' });
  tokenClientId = cfg.clientId;
  tokenClient = oauth2.initTokenClient({
    client_id: cfg.clientId,
    scope: wantSync ? SCOPE + ' ' + SCOPE_APPDATA : SCOPE,
    callback: (resp) => {
      const p = pendingToken; pendingToken = null;
      if (!p) return;
      if (resp.error) {
        const admin = /admin|org_internal|policy/i.test(resp.error + ' ' + (resp.error_description || ''));
        p.reject(new DriveError(admin
          ? 'La cuenta no permite usar esta aplicación (política del administrador de la institución).'
          : 'Google no otorgó el permiso: ' + (resp.error_description || resp.error) + '.', { code: 'DENIED', reason: resp.error }));
      } else if (!oauth2.hasGrantedAllScopes(resp, SCOPE)) {
        p.reject(new DriveError('No se marcó el permiso para Google Drive. Volvé a conectar y aceptá el acceso a los archivos de AeroTeX.', { code: 'DENIED' }));
      } else {
        resp.appdata = oauth2.hasGrantedAllScopes(resp, SCOPE_APPDATA);
        p.resolve(resp);
      }
    },
    error_callback: (err) => {
      const p = pendingToken; pendingToken = null;
      if (!p) return;
      if (err && err.type === 'popup_failed_to_open') p.reject(new DriveError('El navegador bloqueó la ventana de Google. Permití las ventanas emergentes para este sitio y volvé a intentar.', { code: 'POPUP' }));
      else p.reject(new DriveError('Se cerró la ventana de Google antes de terminar.', { code: 'CANCELLED' }));
    },
  });
  return tokenClient;
}

/**
 * Inicia sesión con Google y pide permiso para Drive. Abre una ventana
 * emergente: hay que llamarla como respuesta a un clic o una tecla.
 */
export async function signIn({ selectAccount = false } = {}) {
  if (!isConfigured()) throw new DriveError('Falta configurar la conexión con Google Drive.', { code: 'NOT_CONFIGURED' });
  await loadScript(GIS_SRC);
  const client = getTokenClient();
  if (pendingToken) pendingToken.reject(new DriveError('Solicitud reemplazada.', { code: 'CANCELLED' }));
  const resp = await new Promise((resolve, reject) => {
    pendingToken = { resolve, reject };
    const opts = { prompt: selectAccount ? 'select_account' : '' };
    if (cfg.loginHint && !selectAccount) opts.login_hint = cfg.loginHint;
    client.requestAccessToken(opts);
  });
  token = { value: resp.access_token, expiresAt: Date.now() + (Number(resp.expires_in) || 3600) * 1000 };
  appdata = !!resp.appdata;
  try {
    const a = await request('GET', `${API}/about`, { query: { fields: 'user(emailAddress,displayName)' } });
    user = { email: a.user?.emailAddress || '', name: a.user?.displayName || '' };
  } catch (e) {
    user = { email: '', name: '' };
  }
  return user;
}

/**
 * Olvida la sesión de esta pestaña. Con revoke también se retira el permiso
 * otorgado a AeroTeX (la próxima vez Google vuelve a pedir que lo aceptes):
 * solo para «Olvidar esta computadora».
 */
export function signOut({ revoke = false } = {}) {
  if (revoke && token && window.google?.accounts?.oauth2) {
    try { window.google.accounts.oauth2.revoke(token.value, () => {}); } catch (e) { /* opcional */ }
  }
  token = null;
  user = null;
  appdata = false;
}

// ------------------------------------------------------------------ REST
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function request(method, url, { query, body, headers = {}, raw = false, retries = 3 } = {}) {
  if (!hasToken()) throw new DriveError('La sesión de Google venció. Volvé a conectar con Drive.', { code: 'AUTH' });
  const u = new URL(url);
  if (query) for (const [k, v] of Object.entries(query)) if (v != null && v !== '') u.searchParams.set(k, v);
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(u, { method, body, headers: { Authorization: 'Bearer ' + token.value, ...headers } });
    } catch (e) {
      if (attempt < retries) { await sleep(800 * 2 ** attempt); continue; }
      throw new DriveError('No hay conexión con Google Drive. Revisá internet: tus cambios siguen en esta pestaña.', { code: 'NETWORK' });
    }
    if (res.ok) {
      if (raw) return res;
      const t = await res.text();
      return t ? JSON.parse(t) : {};
    }
    let info = {};
    try { info = (await res.json()).error || {}; } catch (e) { /* sin cuerpo JSON */ }
    const reason = (info.errors && info.errors[0] && info.errors[0].reason) || info.status || '';
    if ((res.status === 429 || res.status >= 500 || /rateLimit/i.test(reason)) && attempt < retries) {
      await sleep(1000 * 2 ** attempt + Math.random() * 400);
      continue;
    }
    if (res.status === 401) {
      token = null;
      throw new DriveError('La sesión de Google venció. Volvé a conectar con Drive.', { status: 401, code: 'AUTH', reason });
    }
    if (res.status === 404) throw new DriveError('El archivo no está en Drive o AeroTeX no tiene acceso a él.', { status: 404, code: 'NOT_FOUND', reason });
    if (res.status === 403 && /storageQuota|quotaExceeded/i.test(reason)) throw new DriveError('Tu Google Drive no tiene espacio libre.', { status: 403, code: 'QUOTA', reason });
    if (res.status === 403) throw new DriveError('Google Drive rechazó la operación: ' + (info.message || 'sin permiso') + '.', { status: 403, code: 'FORBIDDEN', reason });
    throw new DriveError(`Google Drive respondió ${res.status}: ${info.message || res.statusText}.`, { status: res.status, code: 'HTTP', reason });
  }
}

export function getFile(id, fields = FILE_FIELDS) {
  return request('GET', `${API}/files/${encodeURIComponent(id)}`, { query: { fields } });
}

/** Archivos (no carpetas) de una carpeta a los que AeroTeX tiene acceso, más recientes primero. */
export async function listFolder(folderId) {
  const out = [];
  let pageToken = null;
  const q = `'${String(folderId).replace(/['\\]/g, '\\$&')}' in parents and trashed = false and mimeType != '${FOLDER_MIME}'`;
  do {
    const r = await request('GET', `${API}/files`, {
      query: { q, fields: `nextPageToken,files(${FILE_FIELDS})`, orderBy: 'modifiedTime desc', pageSize: '200', spaces: 'drive', pageToken },
    });
    out.push(...(r.files || []));
    pageToken = r.nextPageToken;
  } while (pageToken && out.length < 2000);
  return out;
}

/** Descarga el contenido de un archivo. */
export async function download(id) {
  const res = await request('GET', `${API}/files/${encodeURIComponent(id)}`, { query: { alt: 'media' }, raw: true });
  return new Uint8Array(await res.arrayBuffer());
}

export function createFolder(name, parent = 'root') {
  return request('POST', `${API}/files`, {
    query: { fields: FILE_FIELDS },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parent] }),
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
  });
}

/**
 * Crea (sin id) o reescribe (con id) un archivo con su contenido.
 * metadata: { name, mimeType, parents (solo al crear), description, appProperties }
 */
export async function upload({ id = null, metadata, blob }) {
  const mime = metadata.mimeType || blob.type || 'application/octet-stream';
  const base = id ? `${UPLOAD_API}/files/${encodeURIComponent(id)}` : `${UPLOAD_API}/files`;
  const method = id ? 'PATCH' : 'POST';
  if (blob.size <= MULTIPART_LIMIT) {
    const boundary = 'aerotex-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`, JSON.stringify(metadata),
      `\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`, blob,
      `\r\n--${boundary}--\r\n`,
    ]);
    return request(method, base, {
      query: { uploadType: 'multipart', fields: FILE_FIELDS },
      body, headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    });
  }
  // Subida reanudable (archivos grandes): 1) abrir sesión, 2) enviar el contenido
  const init = await request(method, base, {
    query: { uploadType: 'resumable', fields: FILE_FIELDS },
    body: JSON.stringify(metadata),
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(blob.size) },
    raw: true,
  });
  const session = init.headers.get('Location');
  if (!session) throw new DriveError('Google Drive no devolvió la dirección para subir el archivo.', { code: 'HTTP' });
  const res = await request('PUT', session, { body: blob, headers: { 'Content-Type': mime }, raw: true });
  const meta = await res.json().catch(() => ({}));
  return getFile(meta.id || id);
}

// ------------------------------------------------------------------ Perfil (carpeta oculta de la app)
/**
 * Lee el perfil de AeroTeX de la carpeta oculta (appDataFolder) de tu Drive.
 * Devuelve { id, data } o null si todavía no existe (o no hay permiso).
 */
export async function readProfile() {
  if (!canSync()) return null;
  const r = await request('GET', `${API}/files`, {
    query: { spaces: 'appDataFolder', q: `name = '${PROFILE_NAME}' and trashed = false`, fields: 'files(id,name,modifiedTime)', orderBy: 'modifiedTime desc', pageSize: '10' },
  });
  const f = (r.files || [])[0];
  if (!f) return null;
  let data = null;
  try { data = JSON.parse(new TextDecoder().decode(await download(f.id))); } catch (e) { if (e instanceof DriveError) throw e; }
  return { id: f.id, data: data && typeof data === 'object' ? data : null };
}

/** Crea (sin id) o reescribe el perfil. Devuelve el id del archivo. */
export async function writeProfile(data, id = null) {
  if (!canSync()) throw new DriveError('Falta el permiso de Google para guardar tu perfil.', { code: 'DENIED' });
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const create = () => upload({ metadata: { name: PROFILE_NAME, mimeType: 'application/json', parents: ['appDataFolder'] }, blob });
  if (!id) return (await create()).id;
  try {
    return (await upload({ id, metadata: { name: PROFILE_NAME, mimeType: 'application/json' }, blob })).id;
  } catch (e) {
    if (e.code === 'NOT_FOUND') return (await create()).id;
    throw e;
  }
}

// ------------------------------------------------------------------ Selector de Google (Picker)
async function loadPicker() {
  await loadScript(GAPI_SRC);
  if (window.google?.picker?.PickerBuilder) return;
  await new Promise((resolve, reject) => {
    const fail = () => reject(new DriveError('No se pudo cargar el selector de archivos de Google.', { code: 'NETWORK' }));
    window.gapi.load('picker', { callback: resolve, onerror: fail, timeout: 20000, ontimeout: fail });
  });
}

/**
 * Abre el selector de Google.
 *  kind 'folder': elegir una carpeta de Mi unidad.
 *  kind 'file':   elegir un proyecto (.zip) o un .tex, empezando en parentId.
 * Devuelve { id, name, mimeType, parentId } o null si se cancela.
 */
export async function pick({ kind = 'file', parentId = null, title = '' } = {}) {
  if (!canPick()) throw new DriveError('Para usar el selector de Google falta la clave de API y el número de proyecto (botón de tu cuenta → Mi cuenta).', { code: 'NO_PICKER' });
  if (!hasToken()) await signIn();
  await loadPicker();
  const P = window.google.picker;
  return new Promise((resolve) => {
    let view;
    if (kind === 'folder') {
      view = new P.DocsView(P.ViewId.FOLDERS)
        .setIncludeFolders(true)
        .setSelectFolderEnabled(true)
        .setMimeTypes(FOLDER_MIME)
        .setParent('root');
    } else {
      view = new P.DocsView(P.ViewId.DOCS)
        .setIncludeFolders(true)
        .setMimeTypes(PICK_MIMES)
        .setMode(P.DocsViewMode.LIST);
      if (parentId) view.setParent(parentId);
    }
    const picker = new P.PickerBuilder()
      .setAppId(cfg.appId)
      .setDeveloperKey(cfg.apiKey)
      .setOAuthToken(token.value)
      .addView(view)
      .setLocale('es')
      .setTitle(title)
      .setCallback((data) => {
        const action = data[P.Response.ACTION];
        if (action === P.Action.PICKED) {
          const d = (data[P.Response.DOCUMENTS] || [])[0];
          if (!d) return resolve(null);
          resolve({ id: d[P.Document.ID], name: d[P.Document.NAME], mimeType: d[P.Document.MIME_TYPE], parentId: d[P.Document.PARENT_ID] || null });
        } else if (action === P.Action.CANCEL) resolve(null);
      })
      .build();
    picker.setVisible(true);
  });
}
