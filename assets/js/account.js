// =========================================================================
//  account.js — tu cuenta de AeroTeX.
//
//  · Pantalla de entrada: iniciar sesión, registrarse (primera vez) o entrar
//    sin iniciar sesión.
//  · «Mi cuenta»: ver y modificar los datos cargados al registrarse.
//  · Perfil sincronizado: los datos de Google Cloud y las preferencias se
//    guardan en tu Google Drive, en la carpeta oculta de la aplicación
//    (appDataFolder, archivo aerotex-perfil.json). En otra computadora
//    alcanza con iniciar sesión.
//
//  Tu cuenta de AeroTeX ES tu cuenta de Google: no hay contraseñas propias
//  ni servidor de AeroTeX.
//
//  Dos modos:
//  · SITIO CONFIGURADO (drive-config.js completo, el caso normal): nadie
//    carga datos. La pantalla de entrada solo muestra «Iniciar sesión con
//    Google», la primera vez y las siguientes, en cualquier computadora.
//    En «Mi cuenta → Opciones avanzadas» se pueden usar credenciales propias
//    (override); si no, mandan siempre las del sitio.
//  · SIN CONFIGURAR (drive-config.js vacío, por ejemplo una copia propia):
//    registro con los datos de Google Cloud una vez; en otra computadora se
//    pega el ID de cliente o se abre el «enlace de acceso rápido» (lo lleva
//    después de # — esa parte de la dirección nunca se envía a un servidor).
// =========================================================================

import { h, icon, toast, modal, openMenu, confirmDialog } from './ui.js';
import * as drive from './drive.js';
import { DRIVE_CONFIG } from './drive-config.js';
import { FLOW_PATHS, FOIL_PATH } from './flow-art.js';

export const GUIDE_URL = 'https://github.com/LAG-fc/Herramienta_Elo/blob/HEAD/docs/GOOGLE-DRIVE.md';

// Ajustes que viajan con el perfil (los de diseño de la ventana quedan en cada computadora)
const SYNC_KEYS = ['theme', 'fontSize', 'wrap', 'keyboard', 'server', 'haltOnError', 'autoDelay', 'autoCompile',
  'pdfInvert', 'driveAutosave', 'transformer', 'driveFolder', 'lastDriveFile'];

export const RE = {
  clientId: /^[\w-]+\.apps\.googleusercontent\.com$/,
  apiKey: /^AIza[\w-]{30,}$/,
  appId: /^\d{6,}$/,
  email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/,
};

/** true si drive-config.js trae los datos de Google Cloud: no hay que registrarse. */
export const SITE = RE.clientId.test(DRIVE_CONFIG.clientId || '');

let host = null;          // funciones de app.js
let S = null;             // ajustes (objeto compartido con app.js)
let lastSnap = '';
let quiet = 0;            // > 0: los cambios no cuentan como edición (vienen de Drive o del enlace)
let profileId = null;
let writeTimer = null;
let queue = Promise.resolve();
let syncState = 'off';    // off | ok | error
let lastSync = null;      // { restored, created } del último inicio de sesión
let entryEl = null;
let uid = 0;

// ================================================================== Inicio
/**
 * host: { settings, save, applySettings, isDirty, leave({forget}), toggleTheme, showSettings }
 */
export function initAccount(hostApi) {
  host = hostApi;
  S = host.settings;
  S.drive = { clientId: '', apiKey: '', appId: '', account: '', ...(S.drive || {}) };
  lastSnap = snapshot();
  importAccessLink();
  applyConfig();
  const btn = document.getElementById('btn-account');
  if (btn) btn.addEventListener('click', () => accountMenu(btn));
  renderAccountButton();
  setInterval(renderAccountButton, 30_000); // la sesión de Google dura ~1 h
}

/** ¿La persona eligió usar credenciales propias en vez de las del sitio? */
const overridden = () => SITE && !!S.drive?.override;

/**
 * Datos de Google Cloud vigentes. Con el sitio configurado mandan los de
 * drive-config.js (salvo que la persona haya elegido otros en «Mi cuenta»):
 * así, datos viejos guardados en el navegador o en Drive no los pisan.
 */
export function googleConfig() {
  const d = S.drive || {};
  const mine = !SITE || d.override;
  return {
    clientId: (mine && d.clientId) || DRIVE_CONFIG.clientId || '',
    apiKey: (mine && d.apiKey) || DRIVE_CONFIG.apiKey || '',
    appId: (mine && d.appId) || DRIVE_CONFIG.appId || '',
    loginHint: d.account || '',
    sync: !S.syncOff,
  };
}
export function applyConfig() { drive.configure(googleConfig()); drive.preload(); }
export const isRegistered = () => drive.isConfigured();
export const accountEmail = () => (drive.currentUser()?.email || S.drive?.account || '').toLowerCase();

const own = (v, def) => (v === (def || '') ? '' : v); // no duplicar lo que ya está en drive-config.js

// ================================================================== Cambios de ajustes → perfil
function snapshot() { return JSON.stringify([S.drive, ...SYNC_KEYS.map(k => S[k] ?? null)]); }

/** La llama saveSettings(): si cambió algo del perfil, lo fecha y programa la copia en Drive. */
export function noteSettings() {
  if (!S) return;
  const snap = snapshot();
  if (snap === lastSnap) return;
  lastSnap = snap;
  if (quiet) return;
  S.profileUpdated = Date.now();
  scheduleWrite();
}
function quietly(fn) {
  quiet++;
  try { fn(); host.save(); } finally { quiet--; }
}

/** Guarda lo que la persona escribió en el formulario (cuenta + datos de Google Cloud). */
function saveGoogle(v) {
  const d = S.drive || {};
  const g = {
    clientId: own(v.clientId || '', DRIVE_CONFIG.clientId),
    apiKey: own(v.apiKey || '', DRIVE_CONFIG.apiKey),
    appId: own(v.appId || '', DRIVE_CONFIG.appId),
  };
  S.drive = {
    ...g,
    account: v.account === undefined ? (d.account || '') : String(v.account).trim().toLowerCase(),
  };
  // Con el sitio configurado, solo si escribió datos distintos de los del sitio
  if (SITE && (g.clientId || g.apiKey || g.appId)) S.drive.override = true;
  host.save();
  applyConfig();
}

/** Valores que llegan del enlace o de «ya me registré»: lo guardado en Drive tiene prioridad. */
function setGoogle(v) {
  const d = S.drive || {};
  quietly(() => {
    S.drive = {
      clientId: own(v.clientId, DRIVE_CONFIG.clientId),
      apiKey: v.apiKey ? own(v.apiKey, DRIVE_CONFIG.apiKey) : d.apiKey,
      appId: v.appId ? own(v.appId, DRIVE_CONFIG.appId) : d.appId,
      account: v.account ? v.account.toLowerCase() : d.account,
    };
    S.profileUpdated = 0;
  });
  applyConfig();
}

// ================================================================== Enlace de acceso rápido
const b64u = {
  enc: (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s) => atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)),
};
/** Dirección de AeroTeX que trae los datos de Google Cloud (sin el correo). */
export function accessLink() {
  const c = googleConfig();
  if (!RE.clientId.test(c.clientId)) return '';
  const data = { c: c.clientId };
  if (c.apiKey) data.k = c.apiKey;
  if (c.appId) data.a = c.appId;
  return location.origin + location.pathname + '#acceso=' + b64u.enc(JSON.stringify(data));
}
function parseAccess(text) {
  const m = String(text || '').match(/#acceso=([\w-]+)/);
  if (!m) return null;
  try {
    const o = JSON.parse(b64u.dec(m[1]));
    if (!RE.clientId.test(o.c || '')) return null;
    return { clientId: o.c, apiKey: RE.apiKey.test(o.k || '') ? o.k : '', appId: RE.appId.test(o.a || '') ? o.a : '' };
  } catch (e) { return null; }
}
/** Si se abrió AeroTeX con …#acceso=…, carga los datos y limpia la dirección. */
export function importAccessLink() {
  if (!/^#acceso=/.test(location.hash)) return false;
  const v = parseAccess(location.hash);
  history.replaceState(null, '', location.pathname + location.search);
  if (SITE) {
    // AeroTeX ya trae los datos: el enlace viejo no hace falta (y no pisa nada)
    toast('Este enlace ya no hace falta: AeroTeX ya trae los datos de Google Cloud. Para entrar alcanza con «Iniciar sesión con Google».', { type: 'info', timeout: 8000 });
    return false;
  }
  if (!v) {
    toast('El enlace de acceso rápido está incompleto o dañado. Copialo de nuevo desde «Mi cuenta».', { type: 'warn', timeout: 9000 });
    return false;
  }
  setGoogle(v);
  toast('Datos de acceso cargados desde tu enlace. Ahora iniciá sesión con Google.', { type: 'ok', timeout: 7000 });
  if (entryEl && entryEl.go) entryEl.go('login');
  renderAccountButton();
  return true;
}
async function copyText(text, okMsg = 'Enlace copiado.') {
  try { await navigator.clipboard.writeText(text); toast(okMsg, { type: 'ok', timeout: 2500 }); return true; }
  catch (e) { toast('No se pudo copiar automáticamente: seleccioná el enlace y copialo con Ctrl+C.', { type: 'warn' }); return false; }
}

// ================================================================== Iniciar sesión
/**
 * Abre la ventana de Google (llamar como respuesta a un clic), controla que
 * sea la cuenta registrada y sincroniza el perfil. Lanza DriveError.
 */
export async function signIn({ selectAccount = false, announce = true, switching = false } = {}) {
  const u = await drive.signIn({ selectAccount });
  const want = (S.drive?.account || '').toLowerCase();
  const got = (u.email || '').toLowerCase();
  let changed = false;
  if (want && got && got !== want && switching) changed = true; // pidió otra cuenta a propósito
  else if (want && got && got !== want) {
    renderAccountButton();
    const c = await modal({
      title: 'Otra cuenta de Google', tag: 'MI CUENTA',
      body: h('p', { class: 'help-p', style: { margin: 0, color: 'var(--fg)' } },
        'Entraste como ', h('b', {}, got), ', pero tu cuenta de AeroTeX es ', h('b', {}, want), '. ',
        h('span', { style: { color: 'var(--fg-dim)' } }, 'Si seguís con esta cuenta, pasa a ser la cuenta de AeroTeX en esta computadora.')),
      actions: [{ label: 'Cancelar', value: null }, { label: 'Seguir con esta cuenta', value: 'keep' }, { label: 'Cambiar de cuenta', primary: true, value: 'switch' }],
    });
    if (c === 'switch') { drive.signOut(); return signIn({ selectAccount: true, announce }); }
    if (c !== 'keep') {
      drive.signOut();
      renderAccountButton();
      throw new drive.DriveError('Se canceló el inicio de sesión.', { code: 'CANCELLED' });
    }
    changed = true;
  }
  if (got && got !== want) { quietly(() => { S.drive = { ...S.drive, account: got }; }); applyConfig(); }
  renderAccountButton();
  lastSync = await syncProfile({ accountChanged: changed });
  renderAccountButton();
  if (announce) {
    if (SITE && !want) {
      toast(`¡Listo! Entraste${got ? ' como ' + got : ''}.` + (lastSync?.restored ? ' Se cargaron tus preferencias guardadas en Drive.' : '') + ' La próxima vez —acá o en otra computadora— alcanza con «Iniciar sesión con Google».', { type: 'ok', timeout: 7000 });
    } else {
      toast(`Sesión iniciada${got ? ' como ' + got : ''}.` + (lastSync?.restored ? (SITE ? ' Se cargaron tus preferencias guardadas en Drive.' : ' Se cargaron tus datos guardados en Drive.') : ''), { type: 'ok', timeout: 3500 });
    }
  }
  return u;
}

// ================================================================== Perfil en Drive
function buildProfile() {
  const g = googleConfig();
  return {
    app: 'AeroTeX', version: 1,
    updated: +S.profileUpdated || Date.now(),
    account: (S.drive?.account || '').toLowerCase(),
    google: { clientId: g.clientId, apiKey: g.apiKey, appId: g.appId },
    settings: Object.fromEntries(SYNC_KEYS.map(k => [k, S[k] ?? null])),
  };
}
const sameProfile = (a, b) => JSON.stringify({ ...a, updated: 0 }) === JSON.stringify({ ...b, updated: 0 });

function applyRemote(r) {
  const g = r.google || {}, st = r.settings || {}, d = S.drive || {};
  quietly(() => {
    // Con el sitio configurado, los datos de Google Cloud del perfil son solo
    // informativos: mandan los del sitio (o los propios de esta computadora).
    S.drive = SITE ? { ...d, account: d.account || String(r.account || '').toLowerCase() } : {
      clientId: d.clientId, // el que se acaba de usar para entrar: funciona
      apiKey: RE.apiKey.test(g.apiKey || '') ? own(g.apiKey, DRIVE_CONFIG.apiKey) : d.apiKey,
      appId: RE.appId.test(String(g.appId || '')) ? own(String(g.appId), DRIVE_CONFIG.appId) : d.appId,
      account: d.account || String(r.account || '').toLowerCase(),
    };
    for (const k of SYNC_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(st, k)) continue;
      const v = st[k], cur = S[k];
      if (v == null) { if (cur == null) S[k] = null; }          // no borrar con un vacío
      else if (cur == null || typeof v === typeof cur) S[k] = v;
    }
    S.profileUpdated = +r.updated || Date.now();
  });
  applyConfig();
  host.applySettings();
}

async function syncProfile({ accountChanged = false } = {}) {
  profileId = null;
  if (!drive.canSync()) {
    syncState = 'off';
    if (drive.hasToken() && !S.syncOff) {
      // No se otorgó el permiso: no volver a pedirlo en cada inicio de sesión.
      quietly(() => { S.syncOff = true; });
      applyConfig();
      toast(SITE
        ? 'No se otorgó el permiso para guardar tus preferencias en Drive: en otra computadora vas a empezar con las preferencias de fábrica. Se puede activar en «Mi cuenta».'
        : 'No se otorgó el permiso para guardar tu perfil en Drive: en otra computadora vas a tener que cargar los datos otra vez (o usar tu enlace de acceso rápido). Se puede activar en «Mi cuenta».', { type: 'warn', timeout: 12000 });
    }
    return null;
  }
  try {
    const remote = await drive.readProfile();
    profileId = remote?.id || null;
    const r = remote?.data && remote.data.app === 'AeroTeX' ? remote.data : null;
    const rUpd = +(r?.updated) || 0, lUpd = +S.profileUpdated || 0;
    let restored = false;
    if (r && (accountChanged || rUpd > lUpd)) {
      applyRemote(r);
      restored = true;
      if (!sameProfile(buildProfile(), r)) await writeNow({ bump: true });
    } else if (!r || lUpd > rUpd) {
      if (accountChanged) {
        const email = accountEmail();
        quietly(() => { for (const k of ['driveFolder', 'lastDriveFile']) if (S[k]?.account && S[k].account !== email) S[k] = null; });
      }
      await writeNow({ bump: !lUpd || accountChanged });
    }
    syncState = 'ok';
    return { restored, created: !r };
  } catch (e) {
    console.warn('[AeroTeX] perfil en Drive:', e);
    syncState = 'error';
    return null;
  }
}

function writeNow({ bump = false } = {}) {
  clearTimeout(writeTimer);
  writeTimer = null;
  if (bump) quietly(() => { S.profileUpdated = Date.now(); });
  const job = queue.then(async () => {
    if (!drive.canSync()) return false;
    try {
      profileId = await drive.writeProfile(buildProfile(), profileId);
      syncState = 'ok';
      return true;
    } catch (e) {
      console.warn('[AeroTeX] no se pudo guardar el perfil en Drive:', e);
      syncState = 'error';
      return false;
    }
  });
  queue = job;
  return job;
}
function scheduleWrite() {
  if (!drive.canSync()) return;
  clearTimeout(writeTimer);
  writeTimer = setTimeout(() => writeNow(), 2500);
}
/** Termina de copiar el perfil (antes de cerrar sesión). */
export function flushProfile() { return writeTimer ? writeNow() : queue; }

// ================================================================== Formulario de datos
function steps() {
  const origin = location.origin;
  return h('details', { class: 'steps' }, h('summary', {}, '¿Dónde encuentro estos datos?'),
    h('ol', {},
      h('li', {}, 'Entrá a ', h('b', {}, 'console.cloud.google.com'), ' y creá un proyecto (por ejemplo «AeroTeX»).'),
      h('li', {}, 'APIs y servicios → Biblioteca: habilitá ', h('b', {}, 'Google Drive API'), ' y ', h('b', {}, 'Google Picker API'), '.'),
      h('li', {}, 'Google Auth Platform (pantalla de consentimiento): público ', h('b', {}, 'Externo'), '; en «Público» agregá tu cuenta como ', h('b', {}, 'usuario de prueba'), '.'),
      h('li', {}, 'Credenciales → Crear → ', h('b', {}, 'ID de cliente de OAuth'), ' → Aplicación web. En «Orígenes de JavaScript autorizados» poné ', h('code', {}, origin), '. Copiá el ', h('b', {}, 'ID de cliente'), '.'),
      h('li', {}, 'Credenciales → Crear → ', h('b', {}, 'Clave de API'), '. Restringila a sitios web ', h('code', {}, origin + '/*'), ' y a la API «Google Picker API».'),
      h('li', {}, 'El ', h('b', {}, 'número de proyecto'), ' está en el Panel del proyecto (tarjeta «Información del proyecto»).'),
      h('li', {}, 'Guía completa con capturas de cada paso: ', h('a', { href: GUIDE_URL, target: '_blank', rel: 'noopener' }, 'docs/GOOGLE-DRIVE.md'), '.')));
}

/**
 * Campos de la cuenta y de Google Cloud, con validación en cada campo.
 * La cuenta es opcional: solo sirve para que Google proponga esa cuenta
 * (después de entrar se completa sola con la que elegiste).
 */
function credentialForm(values, { account = true } = {}) {
  const defs = [
    account ? { key: 'account', label: 'Tu cuenta de Google (opcional)', ph: 'usuario@gmail.com', help: 'Para que Google te proponga esa cuenta. Si la dejás vacía, se completa sola al iniciar sesión.', bad: 'Escribí un correo válido (o dejalo vacío).', optional: true } : null,
    { key: 'clientId', label: 'ID de cliente OAuth', ph: '1234567890-abc123def.apps.googleusercontent.com', help: 'Termina en .apps.googleusercontent.com', bad: 'El ID de cliente termina en .apps.googleusercontent.com.' },
    { key: 'apiKey', label: 'Clave de API', ph: 'AIza…', help: 'Empieza con AIza. La usa el selector de archivos de Google.', bad: 'La clave de API empieza con «AIza» y tiene unos 39 caracteres.' },
    { key: 'appId', label: 'Número de proyecto', ph: '123456789012', help: 'Solo dígitos: está en el Panel de tu proyecto de Google Cloud.', bad: 'El número de proyecto tiene solo dígitos (no es el «ID del proyecto»).' },
  ].filter(Boolean);
  const re = { account: RE.email, clientId: RE.clientId, apiKey: RE.apiKey, appId: RE.appId };
  const fields = {};
  const el = h('div', { class: 'cred-form' });
  for (const d of defs) {
    const id = `cred-${d.key}-${++uid}`;
    const input = h('input', {
      id, name: d.key, type: d.key === 'account' ? 'email' : 'text', value: values[d.key] || '', placeholder: d.ph,
      spellcheck: 'false', autocomplete: d.key === 'account' ? 'email' : 'off', autocapitalize: 'off',
      inputmode: d.key === 'appId' ? 'numeric' : null,
    });
    const msg = h('div', { class: 'help' }, d.help);
    const wrap = h('div', { class: 'field cred' }, h('label', { for: id }, d.label), h('div', { class: 'cred-input' }, input, icon('check', 'cred-ok')), msg);
    const clean = () => {
      let v = input.value;
      // Se acepta pegar texto de más (por ejemplo el JSON que descarga Google Cloud)
      if (d.key === 'clientId') { const m = v.match(/[\w-]+\.apps\.googleusercontent\.com/); if (m) v = m[0]; }
      if (d.key === 'apiKey') { const m = v.match(/AIza[\w-]{30,}/); if (m) v = m[0]; }
      if (d.key === 'appId' && /^[\d\s.\-]+$/.test(v)) v = v.replace(/\D/g, '');
      v = v.trim();
      if (v !== input.value) input.value = v;
    };
    const check = (show) => {
      const v = input.value.trim();
      const ok = (d.optional && !v) || re[d.key].test(v);
      wrap.classList.toggle('valid', ok && !!v);
      if (show) { wrap.classList.toggle('invalid', !ok); msg.textContent = ok ? d.help : (v ? d.bad : 'Completá este dato.'); }
      else if (ok && wrap.classList.contains('invalid')) { wrap.classList.remove('invalid'); msg.textContent = d.help; }
      return ok;
    };
    input.addEventListener('input', () => { clean(); check(false); });
    input.addEventListener('blur', () => { if (input.value.trim()) check(true); });
    fields[d.key] = { input, check };
    el.append(wrap);
    check(false);
  }
  return {
    el,
    get: () => Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.input.value.trim()])),
    set(v) { for (const [k, f] of Object.entries(fields)) if (k in v) { f.input.value = v[k] || ''; f.check(false); } },
    ok: () => Object.values(fields).every(f => f.check(false)),
    validate() {
      let first = null;
      for (const f of Object.values(fields)) if (!f.check(true) && !first) first = f.input;
      if (first) first.focus();
      return !first;
    },
  };
}

function currentValues() {
  const g = googleConfig();
  return { account: S.drive?.account || '', clientId: g.clientId, apiKey: g.apiKey, appId: g.appId };
}

function accessLinkBox() {
  const link = accessLink();
  if (!link) return h('p', { class: 'help-p' }, 'El enlace de acceso rápido aparece cuando guardás tu ID de cliente.');
  const input = h('input', { type: 'text', readonly: true, value: link, 'aria-label': 'Enlace de acceso rápido', onfocus: (e) => e.target.select() });
  return h('div', { class: 'access-box' },
    h('p', { class: 'help-p' }, 'En otra computadora entrá a AeroTeX, tocá ', h('b', {}, '«Ya me registré»'), ' y pegá tu ID de cliente. O abrí este ', h('b', {}, 'enlace de acceso rápido'), ' (guardalo en tus marcadores o mandátelo por correo): trae tus datos de Google Cloud y solo te queda iniciar sesión.'),
    h('div', { class: 'access-row' }, input, h('button', { class: 'btn', type: 'button', onclick: () => copyText(link) }, icon('copy'), 'Copiar')),
    h('p', { class: 'help-p small' }, 'El enlace no incluye tu correo ni ninguna contraseña. Los datos de Google Cloud no son secretos: solo funcionan desde la dirección de AeroTeX.'));
}

const initial = (email) => (email || '?').trim().charAt(0).toUpperCase() || '?';
const avatar = (email, cls = '') => h('span', { class: ('avatar ' + cls).trim(), 'aria-hidden': 'true' }, email ? initial(email) : icon('user'));

// ================================================================== Pantalla de entrada
function flowArt() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 700 300');
  svg.setAttribute('class', 'entry-art');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  const g = document.createElementNS(ns, 'g');
  g.setAttribute('id', 'entry-flowlines');
  g.setAttribute('class', 'flow');
  for (const d of FLOW_PATHS) { const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); g.append(p); }
  const pulse = document.createElementNS(ns, 'use');
  pulse.setAttribute('href', '#entry-flowlines');
  pulse.setAttribute('class', 'pulse');
  const foil = document.createElementNS(ns, 'path');
  foil.setAttribute('class', 'foil');
  foil.setAttribute('d', FOIL_PATH);
  const chord = document.createElementNS(ns, 'path');
  chord.setAttribute('class', 'chord');
  chord.setAttribute('d', 'M137 149.5 L540 150');
  svg.append(g, pulse, foil, chord);
  return svg;
}

/**
 * Muestra la pantalla de entrada. Resuelve:
 *  'signed-in' (sesión iniciada) · 'guest' (sin iniciar sesión) · null (se cerró; solo si dismissable)
 */
export function showEntry({ view = 'auto', dismissable = false } = {}) {
  if (entryEl) entryEl.remove();
  drive.preload({ force: true });
  const behind = ['#topbar', '#workspace', '#statusbar', '#transformer'].map(s => document.querySelector(s)).filter(Boolean);
  return new Promise((resolve) => {
    const card = h('section', { class: 'entry-card', 'aria-live': 'polite' });
    const root = h('div', { id: 'entry', class: 'entry', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'AeroTeX: iniciar sesión' });
    let closed = false;
    const finish = (v) => {
      if (closed) return;
      closed = true;
      root.classList.add('leaving');
      behind.forEach(e => { e.inert = false; });
      document.body.classList.remove('entry-open');
      setTimeout(() => root.remove(), 180);
      if (entryEl === root) entryEl = null;
      renderAccountButton();
      resolve(v);
    };

    // ---------- piezas comunes
    const kicker = (t) => h('div', { class: 'entry-kicker' }, t);
    const errBox = () => h('div', { class: 'entry-err', role: 'alert' });
    const divider = () => h('div', { class: 'entry-or' }, h('span', {}, 'o'));
    const linkBtn = (label, onclick) => h('button', { class: 'entry-link', type: 'button', onclick }, label);
    const guest = () => h('div', { class: 'entry-guest' },
      h('button', { class: 'btn', type: 'button', onclick: () => finish('guest') }, 'Entrar sin iniciar sesión'),
      h('span', {}, 'Podés escribir, compilar e importar o descargar .zip. Para abrir y guardar en Drive vas a tener que iniciar sesión.'));
    // Ejecuta una acción con la ventana de Google: desactiva los botones y muestra el error
    const run = async (btn, err, fn) => {
      const ctrls = [...card.querySelectorAll('button, input')].filter(x => !x.disabled);
      ctrls.forEach(x => { x.disabled = true; });
      btn.classList.add('busy');
      err.textContent = '';
      err.classList.remove('info');
      try { await fn(); }
      catch (e) {
        if (e && e.code === 'CANCELLED') {
          err.classList.add('info');
          err.textContent = SITE && !overridden()
            ? 'Se cerró la ventana de Google antes de terminar. Si Google mostró «Acceso bloqueado» (error 403: access_denied), esa cuenta todavía no está habilitada en AeroTeX: hay que agregarla como «usuario de prueba» en el proyecto de Google Cloud (Google Auth Platform → Público).'
            : 'Se cerró la ventana de Google antes de terminar. Si Google mostró un error (por ejemplo «invalid_client» u «origin_mismatch»), revisá tu ID de cliente y que en Google Cloud esté autorizado el origen ' + location.origin + '.';
        }
        else err.textContent = (e && e.message) || String(e);
        console.warn('[AeroTeX] inicio de sesión:', e);
      } finally {
        if (!closed) { ctrls.forEach(x => { x.disabled = false; }); btn.classList.remove('busy'); }
      }
    };
    const editData = async () => { if (await showAccountDialog()) go(isRegistered() ? 'login' : 'welcome'); };

    // ---------- vistas
    const views = {
      login() {
        const acc = S.drive?.account || '';
        const err = errBox();
        const main = h('button', { class: 'btn primary entry-main', type: 'button' }, icon('user'), h('span', {}, 'Iniciar sesión con Google'), h('i', { class: 'spin' }));
        main.onclick = () => run(main, err, async () => { await signIn(); finish('signed-in'); });
        const other = linkBtn('Usar otra cuenta de Google', () => run(other, err, async () => { await signIn({ selectAccount: true, switching: true }); finish('signed-in'); }));
        // Con el sitio configurado no hay registro: la primera vez también es un solo botón
        const intro = acc
          ? 'Entrá con tu cuenta de Google para abrir y guardar tus proyectos en tu Drive.'
          : (SITE
            ? ['Tu cuenta de AeroTeX es tu ', h('b', {}, 'cuenta de Google'), ': no hay que registrarse ni crear contraseñas. Tocá el botón, elegí tu cuenta y aceptá el permiso para guardar tus proyectos en tu Drive. ', h('b', {}, 'Es lo único que hay que hacer'), ', ahora y las próximas veces.']
            : 'Entrá con tu cuenta de Google para abrir y guardar tus proyectos en tu Drive.');
        return [
          kicker(SITE && !acc ? 'BIENVENIDO/A' : 'INICIAR SESIÓN'),
          h('h2', {}, acc ? 'Hola de nuevo' : (SITE ? 'Entrá a AeroTeX' : 'Iniciar sesión')),
          h('p', { class: 'entry-p' }, ...[intro].flat()),
          acc ? h('div', { class: 'entry-acc' }, avatar(acc), h('div', { class: 'who' }, h('b', {}, acc), h('span', {}, 'Cuenta de AeroTeX en esta computadora'))) : null,
          main, err,
          SITE
            ? h('div', { class: 'entry-links' }, other)
            : h('div', { class: 'entry-links' }, other, h('span', { class: 'dot' }, '·'), linkBtn('Mi cuenta y datos de Google Cloud', editData)),
          divider(), guest(),
        ];
      },
      welcome() {
        return [
          kicker('BIENVENIDO/A'),
          h('h2', {}, 'Entrá a AeroTeX'),
          h('p', { class: 'entry-p' }, 'Tu cuenta de AeroTeX es tu ', h('b', {}, 'cuenta de Google'), ': no hay contraseñas nuevas. La primera vez hay que registrarse y cargar, ', h('b', {}, 'una sola vez'), ', los datos de Google Cloud.'),
          h('button', { class: 'btn primary entry-main', type: 'button', onclick: () => go('register') }, icon('plus'), h('span', {}, 'Registrarme (primera vez)')),
          h('button', { class: 'btn entry-second', type: 'button', onclick: () => go('device') }, icon('user'), h('span', {}, 'Ya me registré: iniciar sesión')),
          divider(), guest(),
        ];
      },
      register() {
        const form = credentialForm(currentValues());
        const err = errBox();
        const submit = h('button', { class: 'btn primary entry-main', type: 'submit' }, icon('check'), h('span', {}, 'Registrarme y conectar con Google'), h('i', { class: 'spin' }));
        const el = h('form', { class: 'entry-form', novalidate: true },
          kicker('REGISTRO · UNA SOLA VEZ'),
          h('h2', {}, 'Crear tu cuenta de AeroTeX'),
          h('p', { class: 'entry-p' }, 'Completá estos datos una sola vez. Quedan guardados en esta computadora y en tu Google Drive; después, para entrar, alcanza con ', h('b', {}, '«Iniciar sesión con Google»'), ' — también en otra computadora. Podés cambiarlos cuando quieras en ', h('b', {}, 'Mi cuenta'), '.'),
          steps(), form.el, err, submit,
          h('div', { class: 'entry-links' }, linkBtn('← Volver', () => go(isRegistered() ? 'login' : 'welcome'))));
        el.addEventListener('submit', (e) => {
          e.preventDefault();
          if (!form.validate()) return;
          run(submit, err, async () => {
            saveGoogle(form.get());
            await signIn({ announce: false });
            go('done', { registered: true });
          });
        });
        return [el];
      },
      device() {
        const err = errBox();
        const cid = h('input', { id: 'dev-cid', type: 'text', placeholder: '…apps.googleusercontent.com  o  enlace de acceso rápido', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off' });
        const acc = h('input', { id: 'dev-acc', type: 'email', placeholder: 'usuario@gmail.com', value: S.drive?.account || '', spellcheck: 'false', autocomplete: 'email', autocapitalize: 'off' });
        const submit = h('button', { class: 'btn primary entry-main', type: 'submit' }, icon('user'), h('span', {}, 'Iniciar sesión con Google'), h('i', { class: 'spin' }));
        const el = h('form', { class: 'entry-form', novalidate: true },
          kicker('YA TENGO CUENTA'),
          h('h2', {}, 'Iniciar sesión en esta computadora'),
          h('p', { class: 'entry-p' }, 'Esta computadora todavía no conoce tu ', h('b', {}, 'ID de cliente OAuth'), ' (Google lo pide para abrir su ventana). Pegalo una vez, o pegá tu ', h('b', {}, 'enlace de acceso rápido'), ': la clave de API, el número de proyecto y tus preferencias se recuperan de tu Drive.'),
          h('div', { class: 'field' }, h('label', { for: 'dev-cid' }, 'ID de cliente OAuth o enlace de acceso rápido'), cid,
            h('div', { class: 'help' }, 'Lo encontrás en «Mi cuenta» de otra computadora donde ya entraste, o en Google Cloud → Credenciales.')),
          h('div', { class: 'field' }, h('label', { for: 'dev-acc' }, 'Tu cuenta de Google (opcional)'), acc,
            h('div', { class: 'help' }, 'Para que Google te proponga la cuenta correcta.')),
          err, submit,
          h('div', { class: 'entry-links' }, linkBtn('← Volver', () => go('welcome')), h('span', { class: 'dot' }, '·'), linkBtn('Registrarme', () => go('register'))));
        el.addEventListener('submit', (e) => {
          e.preventDefault();
          const raw = cid.value.trim();
          const link = parseAccess(raw);
          const m = raw.match(/[\w-]+\.apps\.googleusercontent\.com/);
          const v = link || (m ? { clientId: m[0] } : null);
          const email = acc.value.trim().toLowerCase();
          if (!v) { err.textContent = raw ? 'Eso no parece un ID de cliente (termina en .apps.googleusercontent.com) ni un enlace de acceso rápido.' : 'Pegá tu ID de cliente OAuth o tu enlace de acceso rápido.'; cid.focus(); return; }
          if (email && !RE.email.test(email)) { err.textContent = 'La cuenta no parece un correo válido.'; acc.focus(); return; }
          run(submit, err, async () => {
            setGoogle({ ...v, account: email });
            await signIn({ announce: false });
            go('done', { restored: !!lastSync?.restored, missing: !drive.canPick() });
          });
        });
        return [el];
      },
      done({ registered = false, restored = false, missing = false } = {}) {
        const email = accountEmail();
        const synced = drive.canSync() && syncState === 'ok';
        const start = h('button', { class: 'btn primary entry-main', type: 'button', onclick: () => finish('signed-in') }, h('span', {}, 'Empezar'), icon('chevron'));
        return [
          h('div', { class: 'entry-check' }, icon('check')),
          kicker(registered ? 'REGISTRO COMPLETO' : 'SESIÓN INICIADA'),
          h('h2', {}, registered ? 'Tu cuenta quedó registrada' : (restored ? 'Recuperamos tus datos' : 'Listo')),
          h('p', { class: 'entry-p' }, 'Entraste como ', h('b', {}, email || 'tu cuenta de Google'), '. ',
            synced
              ? (registered ? 'Tus datos quedaron guardados en esta computadora y en tu Google Drive, en una carpeta oculta que solo usa AeroTeX (no aparece entre tus archivos).'
                : 'Se cargaron tus datos de Google Cloud y tus preferencias desde tu Google Drive.')
              : 'Tus datos quedaron guardados en esta computadora. No se pudieron copiar a tu Drive (falta el permiso de Google o hubo un problema de conexión); se puede reintentar desde «Mi cuenta».'),
          missing ? h('div', { class: 'entry-note warn' }, icon('alert'), h('div', {},
            h('b', {}, 'Faltan la clave de API y el número de proyecto. '),
            'No estaban guardados en tu Drive. Sin ellos no se puede usar el selector de archivos de Google.',
            h('div', {}, h('button', { class: 'btn sm', type: 'button', onclick: editData }, 'Completar mis datos…')))) : null,
          h('div', { class: 'entry-sub' }, 'EN OTRA COMPUTADORA'),
          accessLinkBox(),
          start,
        ];
      },
    };
    function go(name, arg) {
      card.replaceChildren(...[views[name](arg)].flat().filter(Boolean));
      card.dataset.view = name;
      card.scrollTop = 0;
      const first = card.querySelector('.cred-form input, .entry-form input, .entry-main');
      if (first && matchMedia('(pointer: fine)').matches) {
        setTimeout(() => { // sin robar el foco si ya se hizo clic en un campo
          const a = document.activeElement;
          if (first.isConnected && (!a || a === document.body || !card.contains(a) || a.tagName === 'BUTTON')) first.focus();
        }, 40);
      }
    }
    root.go = go;

    const themeBtn = h('button', { class: 'icon-btn', type: 'button', title: 'Tema claro/oscuro', onclick: () => host.toggleTheme() }, icon('moon', 'icon-moon'), icon('sun', 'icon-sun'));
    root.append(
      h('div', { class: 'entry-bg' }),
      h('header', { class: 'entry-top' },
        h('div', { class: 'brand' }, (() => { const t = document.querySelector('.brand-mark'); return t ? t.cloneNode(true) : null; })(), h('span', { class: 'brand-name' }, 'AERO', h('b', {}, 'TEX'))),
        h('span', { class: 'spacer' }),
        dismissable ? h('button', { class: 'btn sm', type: 'button', onclick: () => finish(null) }, icon('x'), 'Volver al editor') : null,
        themeBtn),
      h('main', { class: 'entry-main-area' },
        h('section', { class: 'entry-hero' },
          h('div', { class: 'entry-kicker' }, 'EDITOR LATEX · INGENIERÍA'),
          h('h1', {}, 'Informes técnicos en LaTeX,', h('br'), h('span', {}, 'con el PDF al lado.')),
          h('p', {}, 'Escribí, compilá sin límites y guardá tus proyectos en tu propio Google Drive.'),
          h('div', { class: 'entry-figure' }, flowArt(),
            h('span', { class: 'cap' }, 'Flujo potencial alrededor de un perfil de Joukowski · α = 6° · condición de Kutta')),
          h('ul', { class: 'entry-feats' },
            h('li', {}, icon('play'), h('span', {}, h('b', {}, 'Compilación sin límites'), ' de tiempo ni de palabras.')),
            h('li', {}, icon('cloud'), h('span', {}, h('b', {}, 'Tus proyectos en tu Drive'), ', como .zip: compatibles con Overleaf.')),
            h('li', {}, icon('transform'), h('span', {}, h('b', {}, 'Transformador a LaTeX'), ': de Word, Excel o la imagen de una tabla.')))),
        card),
      h('footer', { class: 'entry-foot' }, 'Tu cuenta de AeroTeX es tu cuenta de Google. AeroTeX no tiene servidor propio ni guarda contraseñas: tus proyectos y tus datos quedan en tu Google Drive.'));

    behind.forEach(e => { e.inert = true; });
    document.body.classList.add('entry-open');
    document.body.append(root);
    entryEl = root;
    go(view === 'auto' ? (isRegistered() ? 'login' : 'welcome') : view);
  });
}
export const entryOpen = () => !!entryEl;

// ================================================================== Mi cuenta
export async function showAccountDialog() {
  if (SITE) return siteAccountDialog();
  const on = drive.hasToken();
  const email = accountEmail();
  const form = credentialForm(currentValues());
  let ref = null;
  const later = (fn) => () => { if (ref) ref.close(null); setTimeout(fn, 0); };
  let syncLine;
  if (on && drive.canSync()) syncLine = [icon('check'), h('span', {}, h('b', {}, 'Sincronización activada. '), 'Tus datos y preferencias se guardan en tu Google Drive, en una carpeta oculta que solo usa AeroTeX: en otra computadora alcanza con iniciar sesión.')];
  else if (S.syncOff) syncLine = [icon('alert'), h('span', {}, h('b', {}, 'Sincronización desactivada. '), 'No se otorgó el permiso de Google para guardar tu perfil en Drive. ',
    h('button', { class: 'entry-link', type: 'button', onclick: later(enableSync) }, 'Activarla'))];
  else syncLine = [icon('cloud'), h('span', {}, 'Al iniciar sesión, tus datos se guardan también en tu Google Drive (carpeta oculta de AeroTeX), para no volver a cargarlos en otra computadora.')];
  const body = h('div', { class: 'acct' },
    h('div', { class: 'help-section' }, 'CUENTA'),
    h('div', { class: 'entry-acc' + (on ? ' on' : '') }, avatar(email),
      h('div', { class: 'who' }, h('b', {}, email || 'Sin cuenta registrada'), h('span', {}, on ? 'Sesión iniciada' : 'Sin iniciar sesión')),
      on ? h('button', { class: 'btn sm', type: 'button', onclick: later(() => signOutFlow()) }, 'Cerrar sesión')
        : (isRegistered() ? h('button', { class: 'btn sm', type: 'button', onclick: later(signInFromApp) }, 'Iniciar sesión') : null)),
    h('div', { class: 'sync-line' + (on && drive.canSync() ? ' ok' : '') }, ...syncLine),
    h('div', { class: 'help-section' }, 'DATOS DE GOOGLE CLOUD'),
    h('p', { class: 'help-p' }, isRegistered()
      ? 'Los cargaste al registrarte. Cambialos solo si creaste credenciales nuevas en Google Cloud o si cambiás de cuenta.'
      : 'Completalos una sola vez para conectar AeroTeX con tu Google Drive.'),
    steps(), form.el,
    h('div', { class: 'help-section' }, 'OTRA COMPUTADORA'),
    accessLinkBox(),
  );
  const v = await modal({
    title: 'Mi cuenta', tag: 'AEROTEX', body, wide: true,
    onOpen: (ctx) => { ref = ctx; },
    actions: [{ label: 'Cancelar', value: null }, { label: 'Guardar cambios', primary: true, validate: () => form.validate(), getValue: () => form.get() }],
  });
  if (!v) return false;
  const before = googleConfig();
  const unchanged = ['clientId', 'apiKey', 'appId'].every(k => before[k] === v[k]) && (S.drive?.account || '') === v.account.toLowerCase();
  if (unchanged) { toast('No hubo cambios.', { type: 'info', timeout: 2500 }); return true; }
  saveGoogle(v);
  renderAccountButton();
  if (before.clientId !== googleConfig().clientId) {
    toast('Datos guardados. Como cambió el ID de cliente, volvé a iniciar sesión con Google: tus datos se copian a Drive al entrar.', { type: 'ok', timeout: 9000 });
  } else if (drive.canSync()) {
    const ok = await writeNow();
    toast(ok ? 'Datos guardados en esta computadora y en tu Google Drive.' : 'Datos guardados en esta computadora. No se pudieron copiar a Drive: se reintenta con el próximo cambio o al volver a entrar.', { type: ok ? 'ok' : 'warn', timeout: 6000 });
  } else {
    toast('Datos guardados en esta computadora. Se copian a tu Google Drive la próxima vez que inicies sesión.', { type: 'ok', timeout: 6000 });
  }
  return true;
}

/**
 * «Mi cuenta» con el sitio configurado: no hay datos que cargar. Muestra la
 * cuenta y la sincronización; las credenciales propias quedan en
 * «Opciones avanzadas» (solo para quien use su propio proyecto de Google Cloud).
 */
async function siteAccountDialog() {
  const on = drive.hasToken();
  const email = accountEmail();
  const custom = overridden();
  const form = credentialForm(currentValues(), { account: false });
  let ref = null;
  const later = (fn) => () => { if (ref) ref.close(null); setTimeout(fn, 0); };
  let syncLine;
  if (on && drive.canSync()) syncLine = [icon('check'), h('span', {}, h('b', {}, 'Sincronización activada. '), 'Tus preferencias (tema, letra, carpeta de Drive, último proyecto…) se guardan en tu Google Drive, en una carpeta oculta que solo usa AeroTeX.')];
  else if (S.syncOff) syncLine = [icon('alert'), h('span', {}, h('b', {}, 'Sincronización desactivada. '), 'No se otorgó el permiso de Google para guardar tus preferencias en Drive. ',
    h('button', { class: 'entry-link', type: 'button', onclick: later(enableSync) }, 'Activarla'))];
  else syncLine = [icon('cloud'), h('span', {}, 'Al iniciar sesión, tus preferencias se guardan también en tu Google Drive (carpeta oculta de AeroTeX) y te siguen a cualquier computadora.')];
  const restore = h('button', { class: 'btn sm', type: 'button', onclick: () => { form.set({ clientId: DRIVE_CONFIG.clientId, apiKey: DRIVE_CONFIG.apiKey, appId: DRIVE_CONFIG.appId }); restore.disabled = true; } }, 'Volver a los datos de AeroTeX');
  const adv = h('details', { class: 'steps adv' + (custom ? ' custom' : ''), open: custom || null },
    h('summary', {}, 'Opciones avanzadas: usar otro proyecto de Google Cloud'),
    h('p', { class: 'help-p' }, 'AeroTeX ya trae su ID de cliente OAuth, su clave de API y su número de proyecto: ', h('b', {}, 'no hace falta tocar nada'), '. Cambialos solo si querés conectar tu propio proyecto de Google Cloud. El cambio vale solo para esta computadora.'),
    custom ? h('div', { class: 'entry-note warn' }, icon('alert'), h('div', {}, h('b', {}, 'En esta computadora se usan credenciales propias. '), 'Para volver a las de AeroTeX tocá el botón y guardá.', h('div', {}, restore))) : null,
    form.el, steps());
  const body = h('div', { class: 'acct' },
    h('div', { class: 'help-section' }, 'CUENTA'),
    h('div', { class: 'entry-acc' + (on ? ' on' : '') }, avatar(email),
      h('div', { class: 'who' }, h('b', {}, email || 'Todavía no iniciaste sesión'), h('span', {}, on ? 'Sesión iniciada' : (email ? 'Sin iniciar sesión' : 'Tu cuenta de AeroTeX es tu cuenta de Google'))),
      on ? h('button', { class: 'btn sm', type: 'button', onclick: later(() => signOutFlow()) }, 'Cerrar sesión')
        : h('button', { class: 'btn sm', type: 'button', onclick: later(signInFromApp) }, 'Iniciar sesión')),
    on ? h('div', { class: 'entry-links acct-links' }, h('button', { class: 'entry-link', type: 'button', onclick: later(switchAccount) }, 'Usar otra cuenta de Google')) : null,
    h('div', { class: 'sync-line' + (on && drive.canSync() ? ' ok' : '') }, ...syncLine),
    h('div', { class: 'help-section' }, 'EN OTRA COMPUTADORA'),
    h('p', { class: 'help-p' }, 'Entrá a AeroTeX y tocá ', h('b', {}, '«Iniciar sesión con Google»'), '. No hay que cargar ningún dato ni registrarse.'),
    adv,
  );
  const v = await modal({
    title: 'Mi cuenta', tag: 'AEROTEX', body, wide: true,
    onOpen: (ctx) => {
      ref = ctx;
      // «Guardar» solo tiene sentido con las opciones avanzadas abiertas
      const save = ctx.box.querySelector('.modal-foot .btn.primary');
      const sync = () => { if (save) save.hidden = !adv.open; };
      adv.addEventListener('toggle', sync);
      sync();
    },
    actions: [{ label: 'Cerrar', value: null }, {
      label: 'Guardar cambios', primary: true, getValue: () => form.get(),
      validate: () => { if (form.ok()) return true; adv.open = true; return form.validate(); },
    }],
  });
  if (!v) return false;
  const before = googleConfig();
  if (['clientId', 'apiKey', 'appId'].every(k => before[k] === v[k])) return true; // nada que guardar
  saveGoogle(v);
  renderAccountButton();
  const back = !overridden();
  if (before.clientId !== googleConfig().clientId) {
    drive.signOut();
    renderAccountButton();
    toast(back ? 'Listo: se usan otra vez los datos de AeroTeX. Volvé a iniciar sesión con Google.' : 'Credenciales propias guardadas en esta computadora. Volvé a iniciar sesión con Google.', { type: 'ok', timeout: 8000 });
  } else {
    toast(back ? 'Listo: se usan otra vez los datos de AeroTeX.' : 'Credenciales propias guardadas en esta computadora.', { type: 'ok', timeout: 5000 });
  }
  return true;
}

/** Cambiar a otra cuenta de Google (desde «Mi cuenta»). El proyecto abierto no se toca. */
async function switchAccount() {
  try { await flushProfile(); } catch (e) { /* se reintenta después */ }
  try { await signIn({ selectAccount: true, switching: true }); return true; }
  catch (e) {
    if (e && e.code === 'CANCELLED') toast('Se canceló el inicio de sesión de Google.', { type: 'info', timeout: 3500 });
    else toast((e && e.message) || String(e), { type: 'error', timeout: 12000 });
    return false;
  }
}

async function enableSync() {
  quietly(() => { S.syncOff = false; });
  applyConfig();
  drive.signOut();
  renderAccountButton();
  await signInFromApp();
}

/** Iniciar sesión desde el editor (menú de la cuenta, Ajustes). */
export async function signInFromApp() {
  if (!isRegistered()) return (await showEntry({ view: 'welcome', dismissable: true })) === 'signed-in';
  try { await signIn(); return true; }
  catch (e) {
    if (e && e.code === 'CANCELLED') toast('Se canceló el inicio de sesión de Google.', { type: 'info', timeout: 3500 });
    else toast((e && e.message) || String(e), { type: 'error', timeout: 12000 });
    return false;
  }
}

// ================================================================== Botón y menú de la cuenta
export function renderAccountButton() {
  const b = document.getElementById('btn-account');
  if (!b || !S) return;
  const on = drive.hasToken();
  const email = accountEmail();
  b.classList.toggle('on', on);
  b.replaceChildren(on && email ? avatar(email, 'sm') : icon('user'));
  b.title = on ? `Mi cuenta · ${email}` : (email ? `Mi cuenta · ${email} (sin iniciar sesión)` : 'Mi cuenta: iniciar sesión o registrarse');
  window.dispatchEvent(new CustomEvent('aerotex:account'));
}

/**
 * Franja de la cuenta para la pantalla «Inicio» (el botón de la barra queda
 * detrás de ese diálogo). onEntry: abrir la pantalla de registro.
 */
export function accountStrip({ onEntry } = {}) {
  const el = h('div', { class: 'start-account' });
  const render = () => {
    const on = drive.hasToken(), email = accountEmail(), reg = isRegistered();
    const more = h('button', { class: 'icon-btn sm acct-more', type: 'button', title: 'Opciones de la cuenta', 'aria-haspopup': 'menu' }, icon('dots'));
    more.addEventListener('click', () => accountMenu(more));
    el.classList.toggle('on', on);
    const who = h('span', { class: 'who' });
    if (on) who.append('Sesión iniciada como ', h('b', {}, email));
    else if (reg) { who.append('Sin iniciar sesión'); if (email) who.append(' · ', h('b', {}, email)); }
    else who.append('Sin cuenta en esta computadora');
    const parts = [avatar(email, 'sm'), who];
    if (!on) parts.push(reg
      ? h('button', { class: 'entry-link', type: 'button', onclick: () => signInFromApp() }, 'Iniciar sesión')
      : h('button', { class: 'entry-link', type: 'button', onclick: () => onEntry && onEntry() }, 'Registrarme o iniciar sesión'));
    if (reg) parts.push(more);
    el.replaceChildren(...parts);
  };
  const onChange = () => { if (el.isConnected) render(); else window.removeEventListener('aerotex:account', onChange); };
  window.addEventListener('aerotex:account', onChange);
  render();
  return el;
}

export function accountMenu(anchor) {
  renderAccountButton();
  const on = drive.hasToken();
  const email = accountEmail();
  const reg = isRegistered();
  openMenu(anchor, [
    { element: h('div', { class: 'menu-account' }, avatar(email), h('div', { class: 'who' }, h('b', {}, email || 'Sin cuenta'), h('span', {}, on ? 'Sesión iniciada' : 'Sin iniciar sesión'))) },
    'sep',
    on ? null : { label: reg ? 'Iniciar sesión con Google' : 'Registrarme o iniciar sesión…', icon: 'user', onClick: signInFromApp },
    { label: SITE ? 'Mi cuenta…' : 'Mi cuenta y datos de Google Cloud…', icon: 'user', onClick: showAccountDialog },
    // En el celular el botón de Ajustes no entra en la barra: va acá
    host.showSettings && matchMedia('(max-width: 560px)').matches ? { label: 'Ajustes…', icon: 'gear', onClick: host.showSettings } : null,
    reg && !SITE ? { label: 'Copiar enlace de acceso rápido', icon: 'copy', sub: 'Para entrar desde otra computadora', onClick: () => copyText(accessLink(), 'Enlace de acceso rápido copiado.') } : null,
    reg ? 'sep' : null,
    on || reg ? { label: 'Cerrar sesión', icon: 'x', onClick: () => signOutFlow() } : null,
    reg ? { label: 'Olvidar esta computadora…', icon: 'trash', danger: true, sub: 'Para computadoras compartidas', onClick: () => signOutFlow({ forget: true }) } : null,
  ], { className: 'account-menu' });
}

/** Cerrar sesión (y opcionalmente borrar los datos de este navegador). Recarga la página. */
export async function signOutFlow({ forget = false } = {}) {
  if (host.isDirty() && !(await confirmDialog('Cambios sin guardar', 'El proyecto abierto tiene cambios que no se guardaron en Google Drive y se van a perder. ¿Cerrar sesión igual?', { okLabel: 'Cerrar sesión', danger: true }))) return false;
  if (forget && !(await confirmDialog('Olvidar esta computadora', SITE
    ? 'Se borran de este navegador tu cuenta y tus preferencias de AeroTeX, y se retira el permiso que le diste a AeroTeX en tu cuenta de Google. Tus proyectos y preferencias siguen en tu Google Drive: para volver a entrar alcanza con «Iniciar sesión con Google» (y aceptar el permiso otra vez). Conviene en computadoras compartidas (por ejemplo, las de un laboratorio); ahí cerrá también tu sesión de Google en el navegador.'
    : 'Se borran de este navegador tu cuenta, tus datos de Google Cloud y tus preferencias de AeroTeX. Siguen guardados en tu Google Drive: para volver a entrar acá vas a necesitar tu ID de cliente o tu enlace de acceso rápido. Conviene en computadoras compartidas (por ejemplo, las de un laboratorio).',
    { okLabel: 'Olvidar', danger: true }))) return false;
  try { await flushProfile(); } catch (e) { /* se reintenta al volver a entrar */ }
  drive.signOut({ revoke: forget });
  host.leave({ forget });
  return true;
}
