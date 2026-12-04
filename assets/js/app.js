// =========================================================================
//  AeroTeX — aplicación principal
//  Editor LaTeX en el navegador con vista previa del PDF.
//  El proyecto abierto vive solo en la memoria de esta pestaña y se guarda
//  en Google Drive como un .zip (drive.js + project-zip.js). La compilación
//  se hace en un servicio TeX Live en la nube (compiler.js).
// =========================================================================
import { h, icon, toast, openMenu, closeMenu, modal, promptText, confirmDialog, makeDraggable, downloadBlob, formatBytes, debounce, escapeHtml } from './ui.js';
import { Editor } from './editor.js';
import { PdfViewer } from './pdfview.js';
import { compileYtoTech, compileTeXLiveNet, SERVERS, ENGINES } from './compiler.js';
import { parseLatexLog, parseToolOutput } from './logparser.js';
import { buildOutline, wordCount, ext, basename, dirname, isTextPath, IMAGE_EXTENSIONS, stripComments } from './latex-tools.js';
import { loadCatalog, loadTemplateFiles, templateThumb } from './templates.js';
import { buildProjectZip, readProjectZip, normalizePath, guessCompiler, mimeFor, MANIFEST } from './project-zip.js';
import * as drive from './drive.js';
import { DRIVE_CONFIG } from './drive-config.js';
import { legacyProjects, legacyLoad, legacyDeleteAll } from './legacy.js';
import { initTransformer, openTransformer, closeTransformer, transformerOpen, setTheme as setTransformerTheme, projectChanged as transformerProjectChanged } from './transformer.js';

const $ = (sel) => document.querySelector(sel);

// ------------------------------------------------------------------ Ajustes
const DEFAULTS = {
  theme: 'dark', fontSize: 14, wrap: true, keyboard: 'default',
  autoCompile: false, autoDelay: 2500, server: 'ytotech', haltOnError: true,
  pdfInvert: false, view: 'split', splitPct: 50, sidebarW: 250, sidebar: true,
  logHeight: 200, outlinePct: 40, seenTlnetNote: false,
  // Google Drive: datos de Google Cloud (si no están en drive-config.js), cuenta sugerida,
  // carpeta elegida {id, name, account}, último archivo abierto {id, name, account}
  drive: { clientId: '', apiKey: '', appId: '', account: '' },
  driveFolder: null, lastDriveFile: null, driveAutosave: 0,
  transformer: null, // opciones del Transformador a LaTeX
};
const settings = loadSettings();
function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('aerotex.settings') || '{}') }; }
  catch (e) { return { ...DEFAULTS }; }
}
function saveSettings() {
  try { localStorage.setItem('aerotex.settings', JSON.stringify(settings)); } catch (e) { /* modo privado */ }
}

// ------------------------------------------------------------------ Estado
const state = {
  project: null,
  files: new Map(),       // path → {path, kind, content, size}
  tabs: [],
  active: null,
  selectedDir: '',
  expanded: new Set(),
  dirty: new Set(),       // archivos con cambios sin guardar en Drive
  fileRev: new Map(),     // path → número de cambio de su última modificación
  rev: 0,                 // contador de cambios del proyecto
  savedRev: 0,            // valor de rev en el último guardado en Drive
  saving: null,           // promesa del guardado en curso
  saveAgain: false,
  saveError: '',
  lastChange: 0,
  compiling: false,
  pendingCompile: false,
  abort: null,
  lastPdf: null,
  lastPdfUrl: null,
  problems: [],
  outline: [],
  compileStart: 0,
  compileTimer: null,
  assetUrl: null,
};

// ------------------------------------------------------------------ Componentes
let editor, viewer;

async function main() {
  applyTheme();
  editor = new Editor($('#editor'), {
    getFiles: () => state.files,
    onChange: onEditorChange,
    onCursor: (ln, col) => { $('#st-cursor').textContent = `Ln ${ln}, Col ${col}`; highlightOutline(ln); },
    onSave: saveAndCompile,
    onCompile: () => compile(),
    onPasteImage: pasteImage,
  });
  editor.setTheme(settings.theme === 'dark');
  editor.setFontSize(settings.fontSize);
  editor.setWrap(settings.wrap);
  editor.setKeyboard(settings.keyboard);

  viewer = new PdfViewer(
    { scroll: $('#pdf-scroll'), pages: $('#pdf-pages') },
    {
      onPageChange: (n, total) => { $('#page-input').value = total ? n : '–'; $('#page-count').textContent = total || '–'; },
      onZoomChange: (label) => { $('#zoom-label').textContent = label; },
      onTextDblClick: findInSource,
    }
  );

  initLayout();
  initTopbar();
  initSidebar();
  initLogDrawer();
  initPdfToolbar();
  initShortcuts();
  initTransformerSection();
  updateEngineLabels();
  applyDriveConfig();
  updateSaveUi();
  showEditorEmpty();
  renderTree();

  window.addEventListener('beforeunload', (e) => {
    if (isDirty()) { e.preventDefault(); e.returnValue = ''; }
  });
  setInterval(autoSaveTick, 20000);

  // Enlace directo a la sección: …/#transformador
  if (location.hash === '#transformador') { openTransformer(); return; }
  await showStartDialog();
}

// ================================================================== Tema y diseño
function applyTheme() {
  document.documentElement.dataset.theme = settings.theme;
  if (editor) editor.setTheme(settings.theme === 'dark');
  setTransformerTheme(settings.theme === 'dark');
}

function initLayout() {
  const ws = $('#workspace');
  setView(settings.view);
  ws.style.setProperty('--sidebar-w', settings.sidebarW + 'px');
  document.documentElement.style.setProperty('--sidebar-w', settings.sidebarW + 'px');
  $('#editor-pane').style.flexBasis = settings.splitPct + '%';
  if (!settings.sidebar) ws.classList.add('no-sidebar');
  $('#outline-section').style.flexBasis = settings.outlinePct + '%';
  $('#files-section').style.flexBasis = (100 - settings.outlinePct) + '%';
  $('#pdf-stage').classList.toggle('invert', settings.pdfInvert);
  $('#btn-pdf-dark').classList.toggle('active', settings.pdfInvert);

  // Separador editor | PDF
  makeDraggable($('#split-gutter'), {
    axis: 'x',
    onStart: () => ({ w: $('#editor-pane').getBoundingClientRect().width, total: $('#editor-pane').getBoundingClientRect().width + $('#pdf-pane').getBoundingClientRect().width }),
    onMove: (dx, e, c) => {
      const pct = Math.max(18, Math.min(82, ((c.w + dx) / c.total) * 100));
      $('#editor-pane').style.flexBasis = pct + '%';
      settings.splitPct = Math.round(pct * 10) / 10;
    },
    onEnd: () => { saveSettings(); editor.resize(); },
  });
  // Ancho del panel lateral
  makeDraggable($('#sidebar-gutter'), {
    axis: 'x',
    onStart: () => ({ w: $('#sidebar').getBoundingClientRect().width }),
    onMove: (dx, e, c) => {
      const w = Math.max(170, Math.min(480, c.w + dx));
      document.documentElement.style.setProperty('--sidebar-w', w + 'px');
      settings.sidebarW = Math.round(w);
    },
    onEnd: () => { saveSettings(); editor.resize(); },
  });
  // Archivos / esquema
  makeDraggable($('#side-resizer'), {
    axis: 'y',
    onStart: () => ({ h: $('#outline-section').getBoundingClientRect().height, total: $('#sidebar').getBoundingClientRect().height }),
    onMove: (dy, e, c) => {
      const pct = Math.max(12, Math.min(80, ((c.h - dy) / c.total) * 100));
      $('#outline-section').style.flexBasis = pct + '%';
      $('#files-section').style.flexBasis = (100 - pct) + '%';
      settings.outlinePct = Math.round(pct);
    },
    onEnd: saveSettings,
  });

  new ResizeObserver(() => editor.resize()).observe($('#editor'));
}

function setView(view) {
  settings.view = view;
  $('#workspace').dataset.view = view;
  for (const b of document.querySelectorAll('#view-modes button')) b.classList.toggle('active', b.dataset.view === view);
  saveSettings();
  requestAnimationFrame(() => editor && editor.resize());
}

// ================================================================== Barra superior
function initTopbar() {
  $('#btn-sidebar').addEventListener('click', toggleSidebar);
  $('#project-switch').addEventListener('click', (e) => projectMenu(e.currentTarget));
  for (const b of document.querySelectorAll('#view-modes button')) b.addEventListener('click', () => setView(b.dataset.view));
  $('#btn-compile').addEventListener('click', () => state.compiling ? cancelCompile() : compile());
  $('#btn-open').addEventListener('click', () => openFromDrive());
  $('#btn-save').addEventListener('click', () => saveToDrive());
  $('#btn-engine').addEventListener('click', (e) => engineMenu(e.currentTarget));
  const auto = $('#chk-auto');
  auto.checked = settings.autoCompile;
  auto.addEventListener('change', () => {
    settings.autoCompile = auto.checked; saveSettings();
    toast(auto.checked ? `Compilación automática activada: se recompila ${(settings.autoDelay / 1000).toFixed(1)} s después de dejar de escribir.` : 'Compilación automática desactivada.', { type: 'info', timeout: 3000 });
  });
  $('#btn-download-pdf').addEventListener('click', downloadPdf);
  $('#btn-theme').addEventListener('click', () => { settings.theme = settings.theme === 'dark' ? 'light' : 'dark'; saveSettings(); applyTheme(); });
  $('#btn-settings').addEventListener('click', showSettings);
  $('#btn-help').addEventListener('click', showHelp);
  $('#btn-transform').addEventListener('click', () => transformerOpen() ? closeTransformer() : openTransformer());
  $('#st-words').addEventListener('click', showWordCount);
  $('#btn-wordcount').addEventListener('click', showWordCount);
}

function toggleSidebar() {
  const ws = $('#workspace');
  if (matchMedia('(max-width: 900px)').matches) {
    ws.classList.toggle('sidebar-open');
  } else {
    ws.classList.toggle('no-sidebar');
    settings.sidebar = !ws.classList.contains('no-sidebar');
    saveSettings();
  }
  requestAnimationFrame(() => editor.resize());
}

function updateEngineLabels() {
  const eng = ENGINES[state.project?.compiler || 'pdflatex'] || ENGINES.pdflatex;
  const srv = SERVERS[settings.server] || SERVERS.ytotech;
  $('#engine-label').textContent = eng.name;
  $('#server-label').textContent = srv.name;
  $('#st-engine').textContent = `${eng.name} · ${srv.name}`;
}

function engineMenu(anchor) {
  const cur = state.project?.compiler || 'pdflatex';
  openMenu(anchor, [
    { header: 'MOTOR TeX' },
    ...Object.values(ENGINES).map(e => ({
      label: e.name, sub: e.description, checked: e.id === cur,
      onClick: () => { if (!state.project || state.project.compiler === e.id) return; state.project.compiler = e.id; markDirty(); updateEngineLabels(); }
    })),
    'sep',
    { header: 'SERVIDOR DE COMPILACIÓN' },
    ...Object.values(SERVERS).map(s => ({
      label: s.name, sub: s.description, checked: s.id === settings.server,
      onClick: () => { settings.server = s.id; saveSettings(); updateEngineLabels(); showPdfMode(); }
    })),
    'sep',
    { label: `Archivo principal: ${state.project?.main || '—'}`, icon: 'star', disabled: true },
  ]);
}

// ================================================================== Proyectos
//  Hay un solo proyecto abierto a la vez y vive en la memoria de esta
//  pestaña: AeroTeX no guarda proyectos en el navegador. Se guardan en
//  Google Drive como «Nombre.zip» (la primera vez se crea; después se
//  reescribe el mismo archivo).
const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const isDirty = () => !!state.project && state.rev !== state.savedRev;
const fmtDate = (t) => new Date(t).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const hhmm = (t) => new Date(t).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
const whenShort = (t) => new Date(t).toDateString() === new Date().toDateString() ? hhmm(t) : fmtDate(t);
const safeFileName = (s) => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 120) || 'proyecto';
// Para descargas locales: sin tildes (algunos navegadores ignoran nombres no ASCII)
const asciiFileName = (s) => safeFileName(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '_');
const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'proyecto';

/** Registra un cambio del proyecto (path: archivo modificado, si corresponde). */
function markDirty(path) {
  if (!state.project) return;
  state.rev++;
  state.lastChange = Date.now();
  state.saveError = '';
  if (path) { state.dirty.add(path); state.fileRev.set(path, state.rev); }
  updateSaveUi();
}

/** Copia al proyecto el texto de las pestañas del editor. */
function syncEditors() {
  for (const [p, s] of editor.sessions) { const f = state.files.get(p); if (f && f.kind === 'text') f.content = s.getValue(); }
}

/**
 * Carga un proyecto en el editor (reemplaza al abierto).
 * data: { name, files:[{path, kind, content}], main, compiler, created, ui, drive }
 * dirty: true si todavía no está guardado en ningún lado.
 */
function loadProject(data, { dirty = false } = {}) {
  const files = data.files || [];
  const main = data.main || 'main.tex';
  const p = {
    id: newId(), name: data.name || 'Proyecto', main, compiler: data.compiler || 'pdflatex',
    created: data.created || Date.now(), drive: data.drive || null,
    openTabs: data.ui?.openTabs || [main], activePath: data.ui?.activePath || null, expanded: data.ui?.expanded || null,
  };
  state.project = p;
  state.files = new Map();
  for (const r of files) state.files.set(r.path, { path: r.path, kind: r.kind, content: r.content, size: r.kind === 'binary' ? r.content.size : (r.content || '').length });
  state.dirty.clear();
  state.fileRev.clear();
  state.rev = dirty ? 1 : 0;
  state.savedRev = 0;
  state.saveError = '';
  state.problems = [];
  state.expanded = new Set(p.expanded || dirsOf(files.map(r => r.path)).filter(d => d.split('/').length <= 1));
  for (const s of [...editor.sessions.keys()]) editor.closeSession(s);
  state.tabs = (p.openTabs || []).filter(t => state.files.has(t));
  state.active = null;
  $('#project-name').textContent = p.name;
  updateEngineLabels();
  updateSaveUi();
  renderProblems([], '');
  viewer.clear();
  setPdfAvailable(null);
  $('#pdf-empty').hidden = false;
  $('#pdf-meta').textContent = 'sin compilar';
  $('#st-compiled').textContent = '—';
  setStatus('ready');
  showPdfMode();
  const toOpen = (p.activePath && state.files.has(p.activePath)) ? p.activePath : (state.files.has(p.main) ? p.main : [...state.files.keys()].find(k => ext(k) === 'tex'));
  if (toOpen) openFile(toOpen); else { renderTabs(); showEditorEmpty(); }
  renderTree();
  refreshOutline();
  refreshWordCount();
  transformerProjectChanged();
  // Primera compilación automática para ver el PDF de inmediato
  if (state.files.has(p.main)) compile();
}

/** Estado de la interfaz (pestañas, carpetas abiertas): viaja dentro del .zip. */
function persistProject() {
  if (!state.project) return;
  state.project.openTabs = state.tabs;
  state.project.activePath = state.active;
  state.project.expanded = [...state.expanded];
}

function dirsOf(paths) {
  const set = new Set();
  for (const p of paths) {
    const parts = p.replace(/\/$/, '').split('/');
    for (let i = 1; i < parts.length; i++) set.add(parts.slice(0, i).join('/'));
  }
  return [...set];
}

/** Antes de reemplazar el proyecto abierto. Devuelve true para continuar. */
async function confirmLeave() {
  if (!isDirty()) return true;
  const where = state.project.drive ? `«${state.project.drive.name}» de Google Drive` : 'Google Drive';
  const choice = await modal({
    title: 'Cambios sin guardar', tag: 'GOOGLE DRIVE',
    body: h('p', { class: 'help-p', style: { margin: 0, color: 'var(--fg)' } }, `«${state.project.name}» tiene cambios que todavía no se guardaron en ${where}. Si seguís sin guardar, esos cambios se pierden.`),
    actions: [{ label: 'Cancelar', value: null }, { label: 'Descartar cambios', danger: true, value: 'discard' }, { label: 'Guardar en Drive', primary: true, value: 'save' }],
  });
  if (choice === 'discard') return true;
  if (choice === 'save') return saveToDrive();
  return false;
}

function projectMenu(anchor) {
  const p = state.project;
  const d = p?.drive;
  openMenu(anchor, [
    { header: d ? `EN GOOGLE DRIVE · ${d.folderName || 'Drive'}` : 'PROYECTO' },
    { label: 'Abrir desde Google Drive…', icon: 'folder-open', onClick: () => openFromDrive() },
    { label: 'Guardar en Google Drive', icon: 'cloud', kbd: 'Ctrl S', onClick: () => saveToDrive(), disabled: !p },
    { label: 'Guardar una copia en Drive…', icon: 'copy', onClick: () => saveToDrive({ asCopy: true }), disabled: !p },
    { label: 'Ver la carpeta en Google Drive', icon: 'external', onClick: () => window.open(driveFolderUrl(d), '_blank', 'noopener'), disabled: !d },
    'sep',
    { label: 'Nuevo proyecto desde plantilla…', icon: 'plus', onClick: () => showTemplateGallery() },
    { label: 'Importar .zip desde la PC…', icon: 'upload', onClick: () => $('#zip-input').click() },
    { label: 'Descargar .zip a la PC', icon: 'zip', onClick: exportZip, disabled: !p },
    'sep',
    { label: 'Renombrar proyecto…', icon: 'edit', onClick: renameProject, disabled: !p },
    { label: 'Pantalla de inicio', icon: 'list', onClick: () => showStartDialog() },
  ]);
}
const driveFolderUrl = (d) => d?.folderId ? `https://drive.google.com/drive/folders/${encodeURIComponent(d.folderId)}` : 'https://drive.google.com/drive/my-drive';

// ---------------------------------------------------------------- Pantalla de inicio
async function showStartDialog() {
  const legacy = await legacyProjects();
  const last = settings.lastDriveFile;
  const configured = drive.isConfigured();
  let ctxRef = null;
  const close = (v) => ctxRef && ctxRef.close(v);
  const card = (iconName, title, sub, value, primary = false) =>
    h('button', { class: 'start-card' + (primary ? ' primary' : ''), type: 'button', onclick: () => close(value) }, icon(iconName), h('b', {}, title), h('span', {}, sub));
  const body = h('div', {},
    h('p', { class: 'help-p' }, 'Escribí LaTeX a la izquierda y mirá el PDF a la derecha, sin límites de compilación. Los proyectos se guardan en tu ', h('b', {}, 'Google Drive'), ' como archivos .zip; AeroTeX no guarda ningún proyecto en este navegador.'),
    h('div', { class: 'start-grid' },
      card('folder-open', 'Abrir desde Google Drive', configured ? 'Elegí un proyecto (.zip) o un archivo .tex de tu carpeta.' : 'La primera vez se conecta AeroTeX con tu Drive.', { action: 'open' }, true),
      card('plus', 'Nuevo proyecto', 'Desde una plantilla: informe UTN FRH, trabajo práctico o documento en blanco.', { action: 'new' }),
      card('upload', 'Importar .zip de la PC', 'Un proyecto descargado de AeroTeX u Overleaf.', { action: 'import' }),
    ),
    last && configured ? h('button', { class: 'drive-row continue', type: 'button', onclick: () => close({ action: 'last' }) },
      icon('refresh'), h('span', { class: 'n' }, 'Continuar con ', h('b', {}, last.name)), h('span', { class: 'm' }, last.account || 'Google Drive')) : null,
    legacy.length ? h('div', { class: 'legacy' },
      h('div', { class: 'help-section' }, 'EN ESTE NAVEGADOR (VERSIÓN ANTERIOR)'),
      h('p', { class: 'help-p', style: { fontSize: '12px' } }, 'La versión anterior de AeroTeX guardaba los proyectos en el navegador. Abrí cada uno y guardalo en Drive; después podés borrar estas copias.'),
      ...legacy.map(p => h('button', { class: 'drive-row', type: 'button', onclick: () => close({ action: 'legacy', id: p.id }) },
        icon('file-tex'), h('span', { class: 'n' }, p.name), h('span', { class: 'm' }, `${p.files} archivos · ${fmtDate(p.updated || Date.now())}`))),
      h('button', { class: 'btn ghost-danger', type: 'button', onclick: () => close({ action: 'legacy-delete' }) }, icon('trash'), 'Borrar las copias del navegador…'),
    ) : null,
  );
  const r = await modal({
    title: 'AeroTeX', tag: 'INICIO', body, wide: true, dismissable: !!state.project,
    actions: state.project ? [{ label: 'Cerrar', value: null }] : [],
    onOpen: (ctx) => { ctxRef = ctx; },
  });
  if (!r) return;
  let ok = true;
  if (r.action === 'open') ok = await openFromDrive();
  else if (r.action === 'last') ok = await openLast();
  else if (r.action === 'new') return showTemplateGallery({ fromStart: true });
  else if (r.action === 'import') { $('#zip-input').click(); return; }
  else if (r.action === 'legacy') ok = await openLegacy(r.id);
  else if (r.action === 'legacy-delete') {
    if (await confirmDialog('Borrar copias del navegador', `¿Borrar del navegador los ${legacy.length} proyecto(s) de la versión anterior? Los que ya guardaste en Google Drive no se tocan.`, { okLabel: 'Borrar', danger: true })) {
      await legacyDeleteAll();
      toast('Se borraron las copias del navegador.', { type: 'ok' });
    }
    return showStartDialog();
  }
  if (!ok && !state.project) return showStartDialog();
}

async function openLast() {
  const last = settings.lastDriveFile;
  if (!last || !(await ensureDriveSession())) return false;
  if (!(await confirmLeave())) return false;
  return openDriveFile({ id: last.id, name: last.name });
}

async function openLegacy(id) {
  const r = await legacyLoad(id);
  if (!r) { toast('No se encontró ese proyecto en el navegador.', { type: 'warn' }); return false; }
  if (!(await confirmLeave())) return false;
  const p = r.project;
  loadProject({ name: p.name, files: r.files, main: p.main, compiler: p.compiler, created: p.created, ui: { openTabs: p.openTabs, activePath: p.activePath, expanded: p.expanded } }, { dirty: true });
  toast('Proyecto recuperado del navegador. Guardalo en Google Drive con Ctrl+S o con el botón Guardar.', { type: 'info', timeout: 9000 });
  return true;
}

// ---------------------------------------------------------------- Plantillas
async function showTemplateGallery({ fromStart = false } = {}) {
  if (!fromStart && !(await confirmLeave())) return;
  const catalog = await loadCatalog();
  let selected = catalog.templates[0];
  const nameInput = h('input', { type: 'text', value: suggestName(selected), spellcheck: 'false' });
  let nameTouched = false;
  nameInput.addEventListener('input', () => { nameTouched = true; });
  const grid = h('div', { class: 'tpl-grid' });
  const cards = catalog.templates.map(t => {
    const card = h('button', { class: 'tpl-card' + (t === selected ? ' selected' : ''), type: 'button' },
      h('div', { class: 'tpl-thumb', html: templateThumb(t.id) }),
      h('div', { class: 'tpl-info' }, h('b', {}, t.name), h('span', {}, t.description), h('span', { class: 'tags' }, `${t.files.length} archivo${t.files.length > 1 ? 's' : ''} · ${ENGINES[t.compiler]?.name || 'pdfLaTeX'}`)));
    card.addEventListener('click', () => {
      selected = t;
      cards.forEach(c => c.classList.toggle('selected', c === card));
      if (!nameTouched) nameInput.value = suggestName(t);
    });
    card.addEventListener('dblclick', () => box.querySelector('.btn.primary').click());
    grid.append(card);
    return card;
  });
  const intro = h('p', { class: 'help-p' }, 'Elegí una plantilla. Podés modificar todo después; al guardar (Ctrl+S) se crea el .zip en tu Google Drive.');
  const body = h('div', {}, intro, grid, h('div', { class: 'field', style: { marginTop: '16px' } }, h('label', {}, 'Nombre del proyecto'), nameInput));
  let box;
  const result = await modal({
    title: 'Nuevo proyecto', tag: 'PLANTILLAS', body, wide: true,
    onOpen: (ctx) => { box = ctx.box; },
    actions: [
      { label: fromStart && !state.project ? 'Volver' : 'Cancelar', value: null },
      { label: 'Crear proyecto', primary: true, getValue: () => ({ tpl: selected, name: nameInput.value.trim() || selected.name }) },
    ],
  });
  if (!result) { if (fromStart && !state.project) showStartDialog(); return; }
  try {
    const files = await loadTemplateFiles(result.tpl);
    if (fromStart && !(await confirmLeave())) return;
    loadProject({ name: result.name, files, main: result.tpl.main, compiler: result.tpl.compiler });
    setTimeout(() => toast('Consejo: Ctrl+S guarda en Google Drive y compila; Ctrl+Enter solo compila. Con AUTO se recompila al dejar de escribir.', { type: 'info', timeout: 9000 }), 1200);
  } catch (err) {
    console.error(err);
    toast('No se pudo cargar la plantilla: ' + err.message, { type: 'error', timeout: 8000 });
    if (!state.project) showStartDialog();
  }
}

function suggestName(tpl) {
  const base = { 'utn-frh-informe': 'Informe técnico', 'utn-frh-tp': 'Trabajo práctico', 'documento-en-blanco': 'Documento' }[tpl.id] || tpl.name;
  return `${base} ${new Date().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }).replace('/', '-')}`;
}

async function renameProject() {
  const name = await promptText('Renombrar proyecto', 'Nombre', state.project.name, {
    help: state.project.drive ? 'Al guardar, también se renombra el .zip en Google Drive.' : '',
  });
  if (!name || name === state.project.name) return;
  state.project.name = name;
  $('#project-name').textContent = name;
  markDirty();
}

// ---------------------------------------------------------------- ZIP en la PC
async function exportZip() {
  if (!state.project) return;
  syncEditors();
  persistProject();
  try {
    const { blob } = await buildProjectZip(state.project, state.files);
    downloadBlob(blob, asciiFileName(state.project.name) + '.zip');
  } catch (err) {
    console.error(err);
    toast('No se pudo armar el .zip: ' + err.message, { type: 'error', timeout: 10000 });
  }
}

async function importZip(file) {
  try {
    const base = file.name.replace(/\.zip$/i, '');
    const proj = await readProjectZip(file, base);
    if (!(await confirmLeave())) return;
    loadProject({ ...proj, name: base });
    const n = proj.files.filter(f => f.kind !== 'folder').length;
    toast(`Proyecto importado: ${n} archivos. Archivo principal: ${proj.main}. Para guardarlo en Drive: Ctrl+S.`, { type: 'ok', timeout: 6000 });
    if (proj.warnings.length) showZipWarnings(proj.warnings);
  } catch (err) {
    console.error(err);
    toast('No se pudo leer el .zip: ' + err.message, { type: 'error', timeout: 8000 });
  } finally {
    if (!state.project) showStartDialog();
  }
}

function showZipWarnings(list) {
  toast(h('div', {}, h('b', {}, 'Advertencias al abrir el .zip:'),
    h('ul', { style: { margin: '4px 0 0', paddingLeft: '18px' } }, ...list.slice(0, 6).map(w => h('li', {}, w)), list.length > 6 ? h('li', {}, `… y ${list.length - 6} más`) : null)),
  { type: 'warn', timeout: 15000 });
}

// ================================================================== Google Drive
function driveConfig() {
  const d = settings.drive || {};
  return {
    clientId: d.clientId || DRIVE_CONFIG.clientId || '',
    apiKey: d.apiKey || DRIVE_CONFIG.apiKey || '',
    appId: d.appId || DRIVE_CONFIG.appId || '',
    loginHint: d.account || '',
  };
}
function applyDriveConfig() { drive.configure(driveConfig()); drive.preload(); }
const driveEmail = () => (drive.currentUser()?.email || '').toLowerCase();
const GUIDE_URL = 'https://github.com/LAG-fc/Herramienta_Elo/blob/HEAD/docs/GOOGLE-DRIVE.md';

function updateSaveUi() {
  const btn = $('#btn-save'), st = $('#st-saved');
  const p = state.project;
  let cls = 'idle', txt = '—', title = 'Guardar en Google Drive (Ctrl+S)';
  if (p) {
    const where = p.drive ? `${p.drive.folderName ? p.drive.folderName + '/' : ''}${p.drive.name}` : '';
    if (state.uploading) { cls = 'saving'; txt = 'guardando en Drive…'; title = 'Subiendo a Google Drive…'; }
    else if (state.saveError) { cls = 'error'; txt = '⚠ no se guardó en Drive'; title = state.saveError + ' (clic para reintentar)'; }
    else if (isDirty()) { cls = 'dirty'; txt = p.drive ? 'cambios sin guardar' : 'sin guardar en Drive'; title = (p.drive ? `Guardar los cambios en ${where}` : 'Guardar el proyecto en Google Drive por primera vez') + ' (Ctrl+S)'; }
    else if (p.drive) { cls = 'saved'; txt = `en Drive · ${whenShort(p.drive.savedAt)}`; title = `Guardado en Google Drive: ${where}${p.drive.account ? ' · ' + p.drive.account : ''}`; }
    else { cls = 'local'; txt = 'no está en Drive'; title = 'Este proyecto todavía no está en Google Drive (Ctrl+S para guardarlo)'; }
    document.title = `${isDirty() ? '● ' : ''}${p.name} · AeroTeX`;
  } else document.title = 'AeroTeX · Editor LaTeX';
  btn.className = 'tb-btn save ' + cls;
  btn.title = title;
  btn.disabled = !p;
  st.className = 'st-item save-' + cls;
  st.textContent = txt;
  st.title = title;
}

function handleDriveError(err, { retry } = {}) {
  console.warn('[AeroTeX] Google Drive:', err);
  if (err && err.code === 'CANCELLED') { toast('Se canceló el inicio de sesión de Google.', { type: 'info', timeout: 3500 }); return; }
  const action = err && err.code === 'AUTH'
    ? { label: 'Reconectar', onClick: () => (retry ? retry() : ensureDriveSession()) }
    : (retry ? { label: 'Reintentar', onClick: retry } : null);
  toast((err && err.message) || String(err), { type: 'error', timeout: 12000, action });
}

/** Garantiza la sesión de Google (si hace falta abre la ventana de inicio de sesión). */
async function ensureDriveSession({ interactive = true } = {}) {
  if (!drive.isConfigured()) {
    if (!interactive || !(await showDriveSetup())) return false;
  }
  if (drive.hasToken()) return true;
  if (!interactive) return false;
  try {
    let u = await drive.signIn();
    const want = (driveConfig().loginHint || '').toLowerCase();
    if (want && u.email && u.email.toLowerCase() !== want) {
      const c = await modal({
        title: 'Otra cuenta de Google', tag: 'GOOGLE DRIVE',
        body: h('p', { class: 'help-p', style: { margin: 0, color: 'var(--fg)' } }, 'Entraste como ', h('b', {}, u.email), ', pero AeroTeX está configurado para guardar en ', h('b', {}, want), '.'),
        actions: [{ label: 'Cancelar', value: null }, { label: 'Seguir con esta cuenta', value: 'keep' }, { label: 'Cambiar de cuenta', primary: true, value: 'switch' }],
      });
      if (c === 'switch') { drive.signOut(); u = await drive.signIn({ selectAccount: true }); }
      else if (c !== 'keep') { drive.signOut(); return false; }
    }
    toast(`Conectado a Google Drive${u.email ? ' como ' + u.email : ''}.`, { type: 'ok', timeout: 3000 });
    return true;
  } catch (err) {
    handleDriveError(err);
    return false;
  }
}

/** Carpeta de Drive donde se guardan los proyectos (se elige una vez por cuenta). */
async function ensureFolder({ change = false } = {}) {
  const email = driveEmail();
  const f = settings.driveFolder;
  if (!change && f && f.id && (!f.account || !email || f.account === email)) {
    if (state.folderChecked === f.id) return f;
    try {
      const meta = await drive.getFile(f.id, 'id,name,mimeType,trashed');
      if (!meta.trashed && meta.mimeType === drive.FOLDER_MIME) {
        f.name = meta.name; state.folderChecked = f.id; saveSettings();
        return f;
      }
    } catch (err) { if (err.code !== 'NOT_FOUND') throw err; }
    toast(`La carpeta «${f.name}» ya no está disponible en Drive: elegila de nuevo.`, { type: 'warn', timeout: 8000 });
  }
  return chooseFolder();
}

async function chooseFolder() {
  const canPick = drive.canPick();
  const body = h('div', {},
    h('p', { class: 'help-p' }, 'Elegí la carpeta de tu Google Drive donde AeroTeX guarda los proyectos (por ejemplo ', h('b', {}, 'Mi unidad › UTN'), '). Se elige una sola vez; después se cambia en Ajustes.'),
    canPick ? null : h('p', { class: 'help-p', style: { color: 'var(--warn)' } }, 'Para elegir una carpeta que ya existe falta cargar la clave de API y el número de proyecto (Ajustes → Google Drive → Editar). Mientras tanto podés crear una carpeta nueva.'),
    h('p', { class: 'help-p', style: { fontSize: '12px' } }, 'AeroTeX solo accede a esa carpeta y a los archivos que guarda en ella: no puede ver el resto de tu Drive.'),
  );
  const choice = await modal({
    title: 'Carpeta de Google Drive', tag: 'DESTINO', body,
    actions: [{ label: 'Cancelar', value: null }, { label: 'Crear carpeta nueva…', value: 'create' }, ...(canPick ? [{ label: 'Elegir carpeta…', primary: true, value: 'pick' }] : [])],
  });
  if (!choice) return null;
  let folder;
  if (choice === 'pick') {
    const r = await drive.pick({ kind: 'folder', title: 'Elegí la carpeta para tus proyectos (por ejemplo UTN)' });
    if (!r) return null;
    folder = { id: r.id, name: r.name };
  } else {
    const name = await promptText('Crear carpeta en Mi unidad', 'Nombre de la carpeta', 'AeroTeX', {
      help: 'Se crea dentro de Mi unidad. Si la carpeta ya existe (por ejemplo UTN), elegila con «Elegir carpeta…» para no duplicarla.',
    });
    if (!name) return null;
    const r = await drive.createFolder(name);
    folder = { id: r.id, name: r.name };
  }
  settings.driveFolder = { ...folder, account: driveEmail() };
  state.folderChecked = folder.id;
  saveSettings();
  toast(`Carpeta de Drive: ${folder.name}`, { type: 'ok', timeout: 3000 });
  return settings.driveFolder;
}

/** Botón «Abrir»: elegir un proyecto de Google Drive. Devuelve true si se abrió. */
async function openFromDrive() {
  if (!(await ensureDriveSession())) return false;
  let folder;
  try { folder = await ensureFolder(); } catch (err) { handleDriveError(err, { retry: openFromDrive }); return false; }
  if (!folder) return false;
  const listHost = h('div', { class: 'drive-list' }, h('div', { class: 'drive-empty' }, 'Cargando la carpeta…'));
  const body = h('div', {},
    h('div', { class: 'drive-head' },
      h('span', { class: 'chip', title: 'Cuenta de Google' }, icon('user'), driveEmail() || 'cuenta de Google'),
      h('span', { class: 'chip', title: 'Carpeta' }, icon('folder'), folder.name)),
    listHost,
    h('p', { class: 'help-p', style: { fontSize: '12px', marginTop: '10px', marginBottom: 0 } }, 'Se listan los proyectos que AeroTeX guardó en esta carpeta. Para abrir un .zip o un .tex que subiste por tu cuenta a Drive, usá «Buscar en Drive…».'),
  );
  const fill = async (ctx) => {
    try {
      const files = (await drive.listFolder(folder.id)).filter(f => /\.(zip|tex)$/i.test(f.name));
      if (!files.length) { listHost.replaceChildren(h('div', { class: 'drive-empty' }, `Todavía no hay proyectos en «${folder.name}». Creá uno nuevo y guardalo con Ctrl+S.`)); return; }
      listHost.replaceChildren(...files.map(f => {
        const isOpen = state.project?.drive?.fileId === f.id;
        return h('button', { class: 'drive-row' + (isOpen ? ' current' : ''), type: 'button', title: f.name, onclick: () => ctx.close({ action: 'open', file: f }) },
          icon(/\.zip$/i.test(f.name) ? 'zip' : 'file-tex'),
          h('span', { class: 'n' }, f.name),
          h('span', { class: 'm' }, `${fmtDate(Date.parse(f.modifiedTime))}${f.size ? ' · ' + formatBytes(+f.size) : ''}${isOpen ? ' · abierto' : ''}`));
      }));
    } catch (err) {
      listHost.replaceChildren(h('div', { class: 'drive-empty err' }, err.message));
    }
  };
  const result = await modal({
    title: 'Abrir desde Google Drive', tag: 'PROYECTOS', body,
    onOpen: (ctx) => { fill(ctx); },
    actions: [
      { label: 'Cambiar carpeta…', value: { action: 'folder' } },
      ...(drive.canPick() ? [{ label: 'Buscar en Drive…', value: { action: 'pick' } }] : []),
      { label: 'Cerrar', value: null },
    ],
  });
  if (!result) return false;
  if (result.action === 'folder') {
    try { if (await ensureFolder({ change: true })) return openFromDrive(); } catch (err) { handleDriveError(err); }
    return false;
  }
  let file = result.file;
  if (result.action === 'pick') {
    try { file = await drive.pick({ kind: 'file', parentId: folder.id, title: 'Elegí un proyecto (.zip) o un archivo .tex' }); }
    catch (err) { handleDriveError(err); return false; }
    if (!file) return false;
  }
  if (!(await confirmLeave())) return false;
  return openDriveFile(file);
}

/** Descarga y abre un archivo de Drive (.zip de proyecto o .tex suelto). */
async function openDriveFile(file) {
  const closeToast = toast(`Abriendo «${file.name || 'archivo'}» desde Google Drive…`, { type: 'info', timeout: 0 });
  try {
    // Primero los datos (revisión) y después el contenido: si alguien lo cambia
    // en el medio, al guardar se detecta el conflicto en vez de pisarlo.
    const meta = await drive.getFile(file.id);
    if (meta.trashed) throw new Error(`«${meta.name}» está en la papelera de Drive.`);
    const data = await drive.download(file.id);
    const folderId = (meta.parents && meta.parents[0]) || null;
    let folderName = folderId && folderId === settings.driveFolder?.id ? settings.driveFolder.name : '';
    if (folderId && !folderName) folderName = await drive.getFile(folderId, 'name').then(r => r.name).catch(() => '');
    const base = meta.name.replace(/\.(zip|tex)$/i, '');
    if (/\.zip$/i.test(meta.name)) {
      const proj = await readProjectZip(data, base);
      loadProject({
        ...proj, name: base,
        drive: { fileId: meta.id, name: meta.name, folderId, folderName, headRevisionId: meta.headRevisionId || '', account: driveEmail(), savedAt: Date.parse(meta.modifiedTime) || Date.now(), size: +meta.size || data.length },
      });
      if (proj.warnings.length) showZipWarnings(proj.warnings);
      else toast(`Abierto desde Drive: ${folderName ? folderName + '/' : ''}${meta.name}`, { type: 'ok', timeout: 2500 });
    } else if (/\.tex$/i.test(meta.name)) {
      const content = new TextDecoder('utf-8').decode(data);
      const path = normalizePath(meta.name) || 'main.tex';
      loadProject({ name: base, files: [{ path, kind: 'text', content }], main: path, compiler: guessCompiler(content) }, { dirty: true });
      toast(`Se abrió «${meta.name}» como proyecto nuevo. Al guardar (Ctrl+S) se crea «${safeFileName(base)}.zip» con el proyecto completo; el .tex original no se modifica.`, { type: 'info', timeout: 10000 });
    } else {
      throw new Error('AeroTeX abre proyectos .zip o archivos .tex.');
    }
    settings.lastDriveFile = { id: meta.id, name: meta.name, account: driveEmail() };
    saveSettings();
    return true;
  } catch (err) {
    if (err instanceof drive.DriveError) handleDriveError(err, { retry: () => openDriveFile(file) });
    else toast('No se pudo abrir el archivo: ' + err.message, { type: 'error', timeout: 10000 });
    return false;
  } finally {
    closeToast();
  }
}

/**
 * Guarda el proyecto en Google Drive.
 *  · Primera vez (o «copia»): pregunta el nombre y crea «Nombre.zip» en la carpeta.
 *  · Después: reescribe ese mismo archivo, comprobando antes que nadie lo
 *    haya cambiado desde otra pestaña o computadora.
 * Devuelve true si quedó guardado.
 */
async function saveToDrive({ asCopy = false, auto = false } = {}) {
  if (!state.project) return false;
  if (state.saving) {
    if (!asCopy && !auto) state.saveAgain = true;
    return state.saving;
  }
  const run = doSave({ asCopy, auto });
  state.saving = run;
  let ok = false;
  try { ok = await run; }
  finally { state.saving = null; updateSaveUi(); }
  if (state.saveAgain) {
    state.saveAgain = false;
    if (ok && isDirty()) return saveToDrive();
  }
  return ok;
}

async function doSave({ asCopy, auto }) {
  const p = state.project;
  try {
    if (!(await ensureDriveSession({ interactive: !auto }))) return false;
    let email = driveEmail();
    let target = !asCopy && p.drive ? p.drive : null;

    // El proyecto se abrió desde otra cuenta de Google
    if (target && target.account && email && target.account !== email) {
      if (auto) return false;
      const c = await modal({
        title: 'Otra cuenta de Google', tag: 'GOOGLE DRIVE',
        body: h('p', { class: 'help-p', style: { margin: 0, color: 'var(--fg)' } }, 'Este proyecto está en el Drive de ', h('b', {}, target.account), ', pero ahora estás conectado como ', h('b', {}, email), '.'),
        actions: [{ label: 'Cancelar', value: null }, { label: 'Guardar una copia en esta cuenta', value: 'copy' }, { label: 'Cambiar de cuenta', primary: true, value: 'switch' }],
      });
      if (c === 'copy') { target = null; asCopy = true; }
      else if (c === 'switch') {
        drive.signOut();
        if (!(await ensureDriveSession())) return false;
        email = driveEmail();
        if (target.account !== email) { toast(`Seguís conectado como ${email}.`, { type: 'warn' }); return false; }
      } else return false;
    }

    // Comprobar el archivo en Drive antes de reescribirlo
    if (target) {
      let remote = null;
      try { remote = await drive.getFile(target.fileId); } catch (err) { if (err.code !== 'NOT_FOUND') throw err; }
      if (!remote || remote.trashed) {
        if (auto) return false;
        const ok = await confirmDialog('El archivo ya no está en Drive', `No se encontró «${target.name}» en Google Drive (¿se borró o está en la papelera?). ¿Guardar el proyecto como un archivo nuevo?`, { okLabel: 'Guardar como nuevo' });
        if (!ok) return false;
        target = null;
      } else if (target.headRevisionId && remote.headRevisionId && remote.headRevisionId !== target.headRevisionId) {
        if (auto) {
          state.saveError = `«${remote.name}» cambió en Drive desde otra pestaña o computadora: guardá a mano para decidir qué hacer.`;
          toast(state.saveError, { type: 'warn', timeout: 12000, action: { label: 'Guardar…', onClick: () => saveToDrive() } });
          return false;
        }
        const c = await modal({
          title: 'El archivo cambió en Drive', tag: 'CONFLICTO',
          body: h('div', {},
            h('p', { class: 'help-p', style: { color: 'var(--fg)' } }, `«${remote.name}» se modificó en Google Drive el ${fmtDate(Date.parse(remote.modifiedTime))}, después de que lo abriste acá (quizás desde otra pestaña o computadora).`),
            h('p', { class: 'help-p', style: { marginBottom: 0 } }, 'Si lo sobrescribís, esa otra versión no se pierde: queda en el historial de Drive (clic derecho sobre el archivo → Información del archivo → Administrar versiones).')),
          actions: [{ label: 'Cancelar', value: null }, { label: 'Guardar como copia', value: 'copy' }, { label: 'Sobrescribir', danger: true, value: 'overwrite' }],
        });
        if (!c) return false;
        if (c === 'copy') { target = null; asCopy = true; }
      }
      // Si el .zip se renombró en Drive (y no en AeroTeX), se respeta ese nombre
      if (target && remote && remote.name !== target.name && `${safeFileName(p.name)}.zip` === target.name) {
        p.name = remote.name.replace(/\.zip$/i, '');
        $('#project-name').textContent = p.name;
      }
    }

    // Destino nuevo: primer guardado o copia
    let dest = null;
    if (!target) {
      if (auto) return false;
      dest = await firstSaveDialog({ asCopy });
      if (!dest) return false;
      p.name = dest.baseName;
      $('#project-name').textContent = p.name;
    }

    // Armar el .zip (se verifica antes de subirlo)
    syncEditors();
    persistProject();
    const snapRev = state.rev;
    const { blob, manifest } = await buildProjectZip(p, state.files);
    state.uploading = true;
    updateSaveUi();
    const metadata = {
      name: dest ? dest.fileName : `${safeFileName(p.name)}.zip`,
      mimeType: drive.ZIP_MIME,
      description: `Proyecto LaTeX de AeroTeX · archivo principal: ${p.main} · ${manifest.files.length} archivos`,
      appProperties: { aerotex: '1', main: p.main.slice(0, 90) },
    };
    let meta;
    if (dest && dest.replaceId) meta = await drive.upload({ id: dest.replaceId, metadata, blob });
    else if (dest) meta = await drive.upload({ metadata: { ...metadata, parents: [dest.folder.id] }, blob });
    else meta = await drive.upload({ id: target.fileId, metadata, blob });
    if (meta.size != null && Number(meta.size) !== blob.size) throw new Error(`Drive guardó ${meta.size} bytes y se esperaban ${blob.size}. Volvé a guardar.`);

    p.drive = {
      fileId: meta.id, name: meta.name,
      folderId: (meta.parents && meta.parents[0]) || dest?.folder.id || target?.folderId || null,
      folderName: dest ? dest.folder.name : (target?.folderName || ''),
      headRevisionId: meta.headRevisionId || '', account: email, savedAt: Date.now(), size: blob.size,
    };
    // Lo que entró en este .zip queda guardado; lo que se editó mientras subía, no.
    state.savedRev = snapRev;
    for (const path of [...state.dirty]) if ((state.fileRev.get(path) || 0) <= snapRev) state.dirty.delete(path);
    state.saveError = '';
    settings.lastDriveFile = { id: meta.id, name: meta.name, account: email };
    saveSettings();
    renderTabs();
    if (!auto) toast(`Guardado en Drive: ${p.drive.folderName ? p.drive.folderName + '/' : ''}${meta.name} · ${formatBytes(blob.size)}`, { type: 'ok', timeout: 3000 });
    return true;
  } catch (err) {
    state.saveError = (err && err.message) || String(err);
    if (err instanceof drive.DriveError) handleDriveError(err, { retry: () => saveToDrive({ asCopy }) });
    else {
      console.error(err);
      toast('No se pudo guardar en Drive: ' + state.saveError, { type: 'error', timeout: 12000, action: { label: 'Reintentar', onClick: () => saveToDrive({ asCopy }) } });
    }
    return false;
  } finally {
    state.uploading = false;
  }
}

/** Diálogo del primer guardado: nombre del .zip y carpeta. */
async function firstSaveDialog({ asCopy = false } = {}) {
  let folder = await ensureFolder();
  if (!folder) return null;
  const p = state.project;
  let nameValue = safeFileName(asCopy ? `${p.name} (copia)` : p.name);
  for (;;) {
    const input = h('input', { type: 'text', value: nameValue, spellcheck: 'false', autocomplete: 'off' });
    const err = h('div', { class: 'help', style: { color: 'var(--err)' } });
    const replace = h('input', { type: 'checkbox' });
    const replaceRow = h('label', { class: 'check-row', hidden: true }, replace, 'Reemplazar el archivo que ya existe');
    let existing = [];
    const fileName = () => safeFileName(input.value.trim().replace(/\.zip$/i, '')) + '.zip';
    const clash = () => existing.find(f => f.name.toLowerCase() === fileName().toLowerCase());
    const check = () => {
      const c = clash();
      replaceRow.hidden = !c;
      err.textContent = c && !replace.checked ? `Ya hay un «${c.name}» en ${folder.name}: cambiá el nombre o marcá «Reemplazar».` : '';
    };
    const loading = drive.listFolder(folder.id).then(r => { existing = r; check(); }).catch(() => {});
    input.addEventListener('input', () => { nameValue = input.value; check(); });
    replace.addEventListener('change', check);
    const body = h('div', {},
      h('div', { class: 'drive-head' },
        h('span', { class: 'chip', title: 'Cuenta de Google' }, icon('user'), driveEmail() || 'cuenta de Google'),
        h('span', { class: 'chip', title: 'Carpeta de destino' }, icon('folder'), folder.name)),
      h('div', { class: 'field' }, h('label', {}, 'Nombre del archivo'), h('div', { class: 'input-suffix' }, input, h('span', {}, '.zip')), err, replaceRow),
      h('p', { class: 'help-p', style: { fontSize: '12px', marginBottom: 0 } },
        'Se crea un .zip con todos los archivos y carpetas del proyecto, más un índice ', h('code', {}, MANIFEST),
        ' con el archivo principal, el motor, el comando para compilarlo en una PC y una huella SHA-256 de cada archivo para comprobar que se extraiga completo. ',
        'Las próximas veces, ', h('kbd', {}, 'Ctrl'), '+', h('kbd', {}, 'S'), ' reescribe este mismo archivo.'),
    );
    const r = await modal({
      title: asCopy ? 'Guardar una copia en Google Drive' : 'Guardar en Google Drive', tag: asCopy ? 'COPIA' : 'PRIMER GUARDADO', body,
      actions: [
        { label: 'Cambiar carpeta…', value: 'folder' },
        { label: 'Cancelar', value: null },
        {
          label: 'Guardar', primary: true, getValue: () => 'save',
          validate: async () => {
            if (!input.value.trim()) { err.textContent = 'Escribí un nombre.'; return false; }
            await loading;
            check();
            return !(clash() && !replace.checked);
          },
        },
      ],
    });
    if (r === 'folder') { folder = (await ensureFolder({ change: true })) || folder; continue; }
    if (r !== 'save') return null;
    const c = clash();
    return { folder, fileName: fileName(), baseName: fileName().replace(/\.zip$/i, ''), replaceId: c && replace.checked ? c.id : null };
  }
}

/** Ctrl+S: compila y guarda en Drive. */
let lastSaveKey = 0;
function saveAndCompile() {
  if (Date.now() - lastSaveKey < 400) return;
  lastSaveKey = Date.now();
  compile();
  if (!state.project) return;
  if (!drive.isConfigured()) {
    if (!state.warnedNoDrive) {
      state.warnedNoDrive = true;
      toast('Compilando. Para que Ctrl+S también guarde en Google Drive, falta conectarlo (una sola vez).', { type: 'warn', timeout: 10000, action: { label: 'Conectar', onClick: () => saveToDrive() } });
    }
    return;
  }
  saveToDrive();
}

/** Guardado automático opcional (Ajustes): solo proyectos que ya están en Drive. */
function autoSaveTick() {
  const min = +settings.driveAutosave;
  if (!min || !state.project?.drive || !isDirty() || state.saving || !drive.hasToken()) return;
  if (document.querySelector('.modal-backdrop')) return;
  if (Date.now() - state.lastChange < 4000) return; // esperar a que deje de escribir
  if (Date.now() - (state.project.drive.savedAt || 0) < min * 60000) return;
  saveToDrive({ auto: true });
}

/** Datos de Google Cloud (ID de cliente, clave de API, número de proyecto). */
async function showDriveSetup() {
  const mk = (value, placeholder) => h('input', { type: 'text', value: value || '', placeholder, spellcheck: 'false', autocomplete: 'off' });
  const cid = mk(settings.drive.clientId || DRIVE_CONFIG.clientId, '1234567890-abcdef.apps.googleusercontent.com');
  const key = mk(settings.drive.apiKey || DRIVE_CONFIG.apiKey, 'AIza…');
  const app = mk(settings.drive.appId || DRIVE_CONFIG.appId, '123456789012');
  const acc = mk(settings.drive.account, 'usuario@alumnos.frh.utn.edu.ar');
  const err = h('div', { class: 'help', style: { color: 'var(--err)', marginBottom: '10px' } });
  const origin = location.origin;
  const body = h('div', {},
    h('p', { class: 'help-p' }, 'AeroTeX guarda tus proyectos en tu Google Drive. Google exige que cada sitio tenga sus propios datos de acceso: se crean gratis, una sola vez, en Google Cloud (unos 10 minutos). Guía completa: ',
      h('a', { href: GUIDE_URL, target: '_blank', rel: 'noopener' }, 'docs/GOOGLE-DRIVE.md'), '.'),
    h('details', { class: 'steps' }, h('summary', {}, 'Ver los pasos resumidos'),
      h('ol', {},
        h('li', {}, 'Entrá a ', h('b', {}, 'console.cloud.google.com'), ' y creá un proyecto (por ejemplo «AeroTeX»).'),
        h('li', {}, 'APIs y servicios → Biblioteca: habilitá ', h('b', {}, 'Google Drive API'), ' y ', h('b', {}, 'Google Picker API'), '.'),
        h('li', {}, 'Google Auth Platform (pantalla de consentimiento): público ', h('b', {}, 'Externo'), '; en «Público» agregá tu cuenta como ', h('b', {}, 'usuario de prueba'), '.'),
        h('li', {}, 'Credenciales → Crear → ', h('b', {}, 'ID de cliente de OAuth'), ' → Aplicación web. En «Orígenes de JavaScript autorizados» poné ', h('code', {}, origin), '.'),
        h('li', {}, 'Credenciales → Crear → ', h('b', {}, 'Clave de API'), '. Restringila a sitios web ', h('code', {}, origin + '/*'), ' y a la API «Google Picker API».'),
        h('li', {}, 'El ', h('b', {}, 'número de proyecto'), ' está en el Panel del proyecto (Información del proyecto).'))),
    h('div', { class: 'field' }, h('label', {}, 'ID de cliente OAuth'), cid),
    h('div', { class: 'field' }, h('label', {}, 'Clave de API (para el selector de archivos)'), key),
    h('div', { class: 'field' }, h('label', {}, 'Número de proyecto'), app),
    h('div', { class: 'field' }, h('label', {}, 'Cuenta de Google donde guardar (opcional)'), acc,
      h('div', { class: 'help' }, 'Se sugiere al iniciar sesión, y AeroTeX avisa si entrás con otra cuenta.')),
    err,
    h('p', { class: 'help-p', style: { fontSize: '12px', marginBottom: 0 } }, 'Estos datos no son secretos y quedan guardados solo en este navegador. Para no cargarlos en cada computadora se pueden dejar fijos en assets/js/drive-config.js (la cuenta, mejor no: el repositorio es público).'),
  );
  const ok = await modal({
    title: 'Conectar con Google Drive', tag: 'CONFIGURACIÓN', body, wide: true,
    actions: [
      { label: 'Cancelar', value: null },
      {
        label: 'Guardar y conectar', primary: true, getValue: () => true,
        validate: () => {
          const msgs = [];
          if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(cid.value.trim())) msgs.push('El ID de cliente termina en .apps.googleusercontent.com.');
          if (key.value.trim() && !/^AIza[\w-]{30,}$/.test(key.value.trim())) msgs.push('La clave de API empieza con «AIza».');
          if (app.value.trim() && !/^\d{6,}$/.test(app.value.trim())) msgs.push('El número de proyecto tiene solo dígitos.');
          if (acc.value.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(acc.value.trim())) msgs.push('La cuenta no parece un correo válido.');
          err.textContent = msgs.join(' ');
          return !msgs.length;
        },
      },
    ],
  });
  if (!ok) return false;
  const own = (v, def) => (v === (def || '') ? '' : v); // no duplicar lo que ya está en drive-config.js
  settings.drive = {
    clientId: own(cid.value.trim(), DRIVE_CONFIG.clientId),
    apiKey: own(key.value.trim(), DRIVE_CONFIG.apiKey),
    appId: own(app.value.trim(), DRIVE_CONFIG.appId),
    account: acc.value.trim().toLowerCase(),
  };
  saveSettings();
  applyDriveConfig();
  return drive.isConfigured();
}

// ================================================================== Archivos
function initSidebar() {
  $('#btn-new-file').addEventListener('click', () => newFile(state.selectedDir));
  $('#btn-new-folder').addEventListener('click', () => newFolder(state.selectedDir));
  $('#btn-upload').addEventListener('click', () => { if (!state.project) return; uploadTarget = state.selectedDir; $('#file-input').click(); });
  $('#file-input').addEventListener('change', (e) => { uploadFiles([...e.target.files], uploadTarget); e.target.value = ''; });
  $('#zip-input').addEventListener('change', (e) => { if (e.target.files[0]) importZip(e.target.files[0]); e.target.value = ''; });
  // Si se cancela la elección del .zip desde la pantalla de inicio, volver a ella
  $('#zip-input').addEventListener('cancel', () => { if (!state.project) showStartDialog(); });

  // Arrastrar archivos desde el sistema operativo
  const sec = $('#files-section');
  let depth = 0;
  sec.addEventListener('dragenter', (e) => { if (hasOsFiles(e)) { depth++; sec.classList.add('dragover'); } });
  sec.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; sec.classList.remove('dragover'); } });
  sec.addEventListener('dragover', (e) => { if (hasOsFiles(e) || e.dataTransfer.types.includes('application/x-aerotex-path')) e.preventDefault(); });
  sec.addEventListener('drop', (e) => {
    depth = 0; sec.classList.remove('dragover');
    const row = e.target.closest('.tree-row');
    const targetDir = row ? (row.dataset.type === 'dir' ? row.dataset.path : dirname(row.dataset.path)) : '';
    if (hasOsFiles(e)) { e.preventDefault(); uploadFiles([...e.dataTransfer.files], targetDir); return; }
    const src = e.dataTransfer.getData('application/x-aerotex-path');
    if (src) { e.preventDefault(); moveEntry(src, targetDir); }
  });
  $('#file-tree').addEventListener('click', (e) => { if (e.target.id === 'file-tree') { state.selectedDir = ''; renderTree(); } });
}
let uploadTarget = '';
const hasOsFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');

function buildTreeModel() {
  const root = { name: '', path: '', dirs: new Map(), files: [] };
  const ensureDir = (path) => {
    let node = root;
    if (!path) return node;
    let acc = '';
    for (const seg of path.split('/')) {
      acc = acc ? acc + '/' + seg : seg;
      if (!node.dirs.has(seg)) node.dirs.set(seg, { name: seg, path: acc, dirs: new Map(), files: [] });
      node = node.dirs.get(seg);
    }
    return node;
  };
  for (const f of state.files.values()) {
    if (f.kind === 'folder') { ensureDir(f.path.replace(/\/$/, '')); continue; }
    ensureDir(dirname(f.path)).files.push(f);
  }
  return root;
}

function fileIcon(path) {
  const e = ext(path);
  if (['tex', 'ltx', 'sty', 'cls'].includes(e)) return ['file-tex', 'tex'];
  if (e === 'bib') return ['file-bib', 'bib'];
  if (IMAGE_EXTENSIONS.has(e)) return ['file-img', 'img'];
  if (['py', 'm', 'c', 'cpp', 'h', 'js', 'jl', 'r', 'f90', 'lua', 'sh'].includes(e)) return ['file-code', 'code'];
  return ['file', ''];
}

function renderTree() {
  const tree = $('#file-tree');
  const model = buildTreeModel();
  const frag = document.createDocumentFragment();
  const row = (node, depth, type) => {
    const isDir = type === 'dir';
    const path = isDir ? node.path : node.path;
    const name = isDir ? node.name : basename(node.path);
    const open = isDir && state.expanded.has(path);
    const el = h('div', {
      class: 'tree-row' + (open ? ' open' : '') + (!isDir && path === state.active ? ' active' : '') + (isDir && path === state.selectedDir ? ' selected' : ''),
      dataset: { path, type }, draggable: 'true', title: path,
      style: { paddingLeft: (8 + depth * 14) + 'px' },
    });
    el.append(icon('chevron', 'twisty' + (isDir ? '' : ' hidden')));
    const [ic, cls] = isDir ? [open ? 'folder-open' : 'folder', 'folder'] : fileIcon(path);
    el.append(icon(ic, 'ficon ' + cls));
    el.append(h('span', { class: 'fname' }, name));
    if (!isDir && path === state.project?.main) el.append(h('span', { class: 'badge', title: 'Archivo principal (el que se compila)' }, 'MAIN'));
    const menuBtn = h('button', { class: 'icon-btn sm row-menu', title: 'Acciones' }, icon('dots'));
    menuBtn.addEventListener('click', (e) => { e.stopPropagation(); entryMenu(path, type, menuBtn); });
    el.append(menuBtn);
    el.addEventListener('click', () => {
      if (isDir) {
        if (state.expanded.has(path)) state.expanded.delete(path); else state.expanded.add(path);
        state.selectedDir = path;
        renderTree();
        persistProject();
      } else {
        state.selectedDir = dirname(path);
        openFile(path);
      }
    });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); entryMenu(path, type, { x: e.clientX, y: e.clientY }); });
    el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('application/x-aerotex-path', path + (isDir ? '/' : '')); e.dataTransfer.effectAllowed = 'move'; });
    if (isDir) {
      el.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('application/x-aerotex-path') || hasOsFiles(e)) { e.preventDefault(); el.classList.add('drop-target'); } });
      el.addEventListener('dragleave', () => el.classList.remove('drop-target'));
      el.addEventListener('drop', () => el.classList.remove('drop-target'));
    }
    return el;
  };
  const walk = (node, depth) => {
    const dirs = [...node.dirs.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
    const files = node.files.sort((a, b) => {
      if (a.path === state.project?.main) return -1;
      if (b.path === state.project?.main) return 1;
      return basename(a.path).localeCompare(basename(b.path), 'es');
    });
    for (const d of dirs) {
      frag.append(row(d, depth, 'dir'));
      if (state.expanded.has(d.path)) walk(d, depth + 1);
    }
    for (const f of files) frag.append(row(f, depth, 'file'));
  };
  walk(model, 0);
  tree.replaceChildren(frag);
  if (!state.files.size) tree.append(h('div', { class: 'outline-empty' }, state.project ? 'Proyecto vacío.' : 'Ningún proyecto abierto. Usá «Abrir» o creá uno nuevo.'));
}

function entryMenu(path, type, anchor) {
  const isDir = type === 'dir';
  const items = [];
  if (isDir) {
    items.push({ label: 'Nuevo archivo aquí…', icon: 'file-plus', onClick: () => newFile(path) });
    items.push({ label: 'Nueva carpeta aquí…', icon: 'folder-plus', onClick: () => newFolder(path) });
    items.push({ label: 'Subir archivos aquí…', icon: 'upload', onClick: () => { uploadTarget = path; $('#file-input').click(); } });
    items.push('sep');
  } else {
    if (ext(path) === 'tex' && path !== state.project.main) items.push({ label: 'Usar como archivo principal', icon: 'star', onClick: () => setMain(path) });
    items.push({ label: 'Descargar', icon: 'download', onClick: () => downloadEntry(path) });
    items.push({ label: 'Duplicar', icon: 'copy', onClick: () => duplicateEntry(path) });
  }
  items.push({ label: 'Renombrar / mover…', icon: 'edit', onClick: () => renameEntry(path, isDir) });
  items.push({ label: 'Eliminar…', icon: 'trash', danger: true, onClick: () => deleteEntry(path, isDir) });
  openMenu(anchor, items);
}

function uniquePath(path) {
  if (!state.files.has(path)) return path;
  const e = ext(path);
  const base = e ? path.slice(0, -(e.length + 1)) : path;
  for (let i = 2; ; i++) {
    const cand = e ? `${base}-${i}.${e}` : `${base}-${i}`;
    if (!state.files.has(cand)) return cand;
  }
}

async function newFile(dir = '') {
  if (!state.project) return;
  const name = await promptText('Nuevo archivo', 'Nombre (con extensión)', dir ? dir + '/seccion.tex' : 'seccion.tex', {
    help: 'Podés incluir carpetas: secciones/06-anexo.tex. Para incluirlo en el documento usá \\input{secciones/06-anexo}.',
    validate: (v) => !normalizePath(v) ? 'Nombre inválido.' : state.files.has(normalizePath(v)) ? 'Ya existe un archivo con ese nombre.' : '',
  });
  if (!name) return;
  const path = normalizePath(name);
  const content = ext(path) === 'tex' ? `% ${basename(path)}\n\\section{${basename(path).replace(/\.tex$/, '').replace(/^\d+[-_]/, '').replace(/[-_]/g, ' ')}}\n\n` : '';
  const f = { path, kind: isTextPath(path) ? 'text' : 'text', content, size: content.length };
  state.files.set(path, f);
  markDirty(path);
  expandTo(path);
  openFile(path);
  renderTree();
}

async function newFolder(dir = '') {
  if (!state.project) return;
  const name = await promptText('Nueva carpeta', 'Nombre', dir ? dir + '/carpeta' : 'figuras', {
    validate: (v) => !normalizePath(v) ? 'Nombre inválido.' : '',
  });
  if (!name) return;
  const path = normalizePath(name);
  if ([...state.files.keys()].some(k => k === path + '/' || k.startsWith(path + '/'))) { state.expanded.add(path); renderTree(); return; }
  state.files.set(path + '/', { path: path + '/', kind: 'folder', content: '', size: 0 });
  markDirty();
  expandTo(path + '/x');
  state.selectedDir = path;
  renderTree();
  persistProject();
}

function expandTo(path) {
  const parts = path.split('/');
  for (let i = 1; i < parts.length; i++) state.expanded.add(parts.slice(0, i).join('/'));
}

async function uploadFiles(list, dir = '') {
  if (!state.project || !list.length) return;
  let count = 0, big = 0;
  const recs = [];
  for (const file of list) {
    let path = normalizePath((dir ? dir + '/' : '') + file.name);
    if (!path) continue;
    if (state.files.has(path)) {
      const ok = await confirmDialog('Reemplazar archivo', `Ya existe «${path}». ¿Reemplazarlo?`, { okLabel: 'Reemplazar' });
      if (!ok) continue;
    }
    if (file.size > 8 * 1024 * 1024) big++;
    let f;
    if (isTextPath(path)) {
      const text = await file.text();
      f = { path, kind: 'text', content: text, size: text.length };
      editor.setContent(path, text);
    } else {
      const blob = new Blob([await file.arrayBuffer()], { type: file.type || mimeFor(path) });
      f = { path, kind: 'binary', content: blob, size: blob.size };
    }
    state.files.set(path, f);
    recs.push({ path, kind: f.kind });
    count++;
    expandTo(path);
  }
  if (!recs.length) return;
  // Quitar marcador de carpeta vacía si ahora tiene contenido
  if (dir && state.files.has(dir + '/')) state.files.delete(dir + '/');
  for (const r of recs) markDirty(r.path);
  renderTree();
  persistProject();
  toast(`${count} archivo${count > 1 ? 's' : ''} subido${count > 1 ? 's' : ''}${dir ? ' a ' + dir + '/' : ''}.`, { type: 'ok', timeout: 2500 });
  if (big) toast('Hay imágenes de más de 8 MB: hacen más lenta la compilación. Convertilas a JPG o reducí su resolución.', { type: 'warn', timeout: 9000 });
  if (count === 1 && IMAGE_EXTENSIONS.has(ext(recs[0].path))) openFile(recs[0].path);
}

async function pasteImage(file) {
  if (!state.project) return;
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
  const folder = [...state.files.keys()].some(k => k.startsWith('figuras/')) ? 'figuras/' : '';
  const extn = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
  const name = await promptText('Imagen pegada', 'Guardar como', `${folder}captura-${stamp}.${extn}`, {
    help: 'Se agrega al proyecto y se inserta una figura en el cursor.',
    validate: (v) => !normalizePath(v) ? 'Nombre inválido.' : '',
  });
  if (!name) return;
  const path = uniquePath(normalizePath(name));
  const blob = new Blob([await file.arrayBuffer()], { type: file.type });
  state.files.set(path, { path, kind: 'binary', content: blob, size: blob.size });
  markDirty(path);
  expandTo(path);
  renderTree();
  const label = basename(path).replace(/\.[^.]+$/, '').replace(/[^\w-]/g, '-');
  editor.insertSnippet(`\\begin{figure}[H]\n\t\\centering\n\t\\includegraphics[width=\${1:0.8}\\textwidth]{${path}}\n\t\\caption{\${2:Descripción de la figura.}}\n\t\\label{fig:\${3:${label}}}\n\\end{figure}\n`);
}

async function renameEntry(path, isDir) {
  const from = isDir ? path.replace(/\/$/, '') : path;
  const name = await promptText(isDir ? 'Renombrar carpeta' : 'Renombrar / mover archivo', 'Nueva ruta', from, {
    help: 'Cambiá la carpeta en la ruta para moverlo (ej.: figuras/grafico.png). Recordá actualizar las referencias en el código.',
    validate: (v) => {
      const p = normalizePath(v);
      if (!p) return 'Nombre inválido.';
      if (p === from) return '';
      if (!isDir && state.files.has(p)) return 'Ya existe un archivo con ese nombre.';
      if (isDir && p.startsWith(from + '/')) return 'No se puede mover una carpeta dentro de sí misma.';
      return '';
    },
  });
  if (!name) return;
  const to = normalizePath(name);
  if (to === from) return;
  await moveEntry(isDir ? from + '/' : from, isDir ? dirname(to) : dirname(to), isDir ? basename(to) : basename(to));
}

/** Mueve un archivo o carpeta (src termina en / si es carpeta) a targetDir, opcionalmente con otro nombre */
async function moveEntry(src, targetDir, newName) {
  const isDir = src.endsWith('/');
  const srcPath = isDir ? src.slice(0, -1) : src;
  const name = newName || basename(srcPath);
  const dest = (targetDir ? targetDir + '/' : '') + name;
  if (dest === srcPath) return;
  if (isDir && (dest + '/').startsWith(srcPath + '/')) return toast('No se puede mover una carpeta dentro de sí misma.', { type: 'warn' });
  const moves = [];
  for (const k of state.files.keys()) {
    if (isDir ? (k === srcPath + '/' || k.startsWith(srcPath + '/')) : k === srcPath) {
      const to = dest + k.slice(srcPath.length);
      if (state.files.has(to) && !isDir) return toast(`Ya existe «${to}».`, { type: 'warn' });
      moves.push({ from: k, to });
    }
  }
  if (!moves.length) return;
  syncEditors();
  for (const { from, to } of moves) {
    const f = state.files.get(from);
    state.files.delete(from);
    state.files.set(to, { ...f, path: to });
    editor.renameSession(from, to);
    state.tabs = state.tabs.map(t => t === from ? to : t);
    if (state.active === from) state.active = to;
    if (state.project.main === from) state.project.main = to;
    state.dirty.delete(from);
    markDirty(to.endsWith('/') ? null : to); // la copia de Drive todavía tiene la ruta vieja
  }
  expandTo(dest + (isDir ? '/x' : ''));
  if (isDir) state.expanded.add(dest);
  await persistProject();
  renderTree();
  renderTabs();
  refreshOutline();
}

async function deleteEntry(path, isDir) {
  const target = isDir ? path.replace(/\/$/, '') : path;
  const victims = [...state.files.keys()].filter(k => isDir ? (k === target + '/' || k.startsWith(target + '/')) : k === target);
  const msg = isDir ? `¿Eliminar la carpeta «${target}» y sus ${victims.filter(v => !v.endsWith('/')).length} archivo(s)?` : `¿Eliminar «${target}»?`;
  if (!(await confirmDialog('Eliminar', msg + ' No se puede deshacer.', { okLabel: 'Eliminar', danger: true }))) return;
  for (const v of victims) {
    state.files.delete(v);
    state.dirty.delete(v);
    editor.closeSession(v);
    state.tabs = state.tabs.filter(t => t !== v);
  }
  markDirty();
  if (victims.includes(state.active)) {
    state.active = null;
    const next = state.tabs.at(-1);
    if (next) openFile(next); else showEditorEmpty();
  }
  await persistProject();
  renderTree();
  renderTabs();
  refreshOutline();
}

async function duplicateEntry(path) {
  const f = state.files.get(path);
  const to = uniquePath(path);
  state.files.set(to, { ...f, path: to });
  markDirty(to);
  renderTree();
  openFile(to);
}

function downloadEntry(path) {
  const f = state.files.get(path);
  const blob = f.kind === 'binary' ? f.content : new Blob([f.content], { type: 'text/plain;charset=utf-8' });
  downloadBlob(blob, basename(path));
}

async function setMain(path) {
  state.project.main = path;
  markDirty();
  renderTree();
  refreshOutline();
  refreshWordCount();
  toast(`Archivo principal: ${path}`, { type: 'ok', timeout: 2500 });
}

// ================================================================== Pestañas y editor
function openFile(path) {
  const f = state.files.get(path);
  if (!f || f.kind === 'folder') return;
  if (!state.tabs.includes(path)) state.tabs.push(path);
  state.active = path;
  if (f.kind === 'text') {
    $('#asset-view').hidden = true;
    $('#empty-editor').hidden = true;
    $('#editor').style.visibility = 'visible';
    editor.open(path, f.content);
    editor.setProblems(state.problems);
    requestAnimationFrame(() => editor.focus());
  } else {
    showAsset(f);
  }
  $('#st-file').textContent = path;
  renderTabs();
  renderTree();
  highlightOutline(null);
  persistProjectSoon();
  transformerProjectChanged();
}

function showAsset(f) {
  const view = $('#asset-view');
  if (state.assetUrl) URL.revokeObjectURL(state.assetUrl);
  state.assetUrl = URL.createObjectURL(f.content);
  view.replaceChildren();
  const e = ext(f.path);
  const meta = h('div', { class: 'meta' }, h('b', {}, f.path), ' · ', formatBytes(f.content.size));
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(e)) {
    const img = h('img', { src: state.assetUrl, alt: f.path });
    img.addEventListener('load', () => meta.append(` · ${img.naturalWidth} × ${img.naturalHeight} px`));
    view.append(img, meta, h('div', { class: 'meta' }, 'Para usarla: ', h('code', {}, `\\includegraphics[width=0.8\\textwidth]{${f.path}}`)));
  } else if (e === 'pdf') {
    view.append(h('iframe', { src: state.assetUrl, style: { width: '100%', flex: '1', border: '0', background: '#fff' }, title: f.path }), meta);
  } else {
    view.append(icon('file', 'big'), meta, h('div', { class: 'meta' }, 'Archivo binario: no se puede editar como texto.'));
  }
  view.append(h('button', { class: 'btn', onclick: () => downloadEntry(f.path) }, icon('download'), 'Descargar'));
  view.hidden = false;
  $('#empty-editor').hidden = true;
  $('#editor').style.visibility = 'hidden';
}

function showEditorEmpty() {
  $('#asset-view').hidden = true;
  $('#editor').style.visibility = 'hidden';
  $('#empty-editor').hidden = false;
  $('#st-file').textContent = '—';
}

function renderTabs() {
  const bar = $('#tabs');
  bar.replaceChildren(...state.tabs.map(path => {
    const d = dirname(path);
    const tab = h('div', { class: 'tab' + (path === state.active ? ' active' : '') + (state.dirty.has(path) ? ' unsaved' : ''), role: 'tab', title: path },
      icon(fileIcon(path)[0], 'ficon'),
      d ? h('span', { class: 'dir' }, d + '/') : null,
      h('span', {}, basename(path)),
    );
    const close = h('button', { class: 'close', title: 'Cerrar' }, icon('x'));
    close.addEventListener('click', (e) => { e.stopPropagation(); closeTab(path); });
    tab.append(close);
    tab.addEventListener('click', () => openFile(path));
    tab.addEventListener('auxclick', (e) => { if (e.button === 1) closeTab(path); });
    return tab;
  }));
  const act = bar.querySelector('.tab.active');
  if (act) act.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function closeTab(path) {
  const i = state.tabs.indexOf(path);
  if (i < 0) return;
  state.tabs.splice(i, 1);
  if (state.active === path) {
    state.active = null;
    const next = state.tabs[Math.min(i, state.tabs.length - 1)];
    if (next) openFile(next); else showEditorEmpty();
  }
  renderTabs();
  persistProjectSoon();
}

const persistProjectSoon = debounce(() => persistProject(), 800);

// ---------------------------------------------------------------- Cambios
function onEditorChange(path, value) {
  const f = state.files.get(path);
  if (!f) return;
  f.content = value;
  f.size = value.length;
  const wasDirty = state.dirty.has(path);
  markDirty(path);
  if (!wasDirty) renderTabs();
  refreshOutlineSoon();
  refreshWordCountSoon();
  if (settings.autoCompile) scheduleAutoCompile();
}

// ================================================================== Compilación
let autoTimer = null;
function scheduleAutoCompile() { clearTimeout(autoTimer); autoTimer = setTimeout(() => compile({ auto: true }), settings.autoDelay); }
function cancelAutoCompile() { clearTimeout(autoTimer); }

function setStatus(kind, text) {
  const el = $('#st-state');
  el.className = 'st-item ' + (kind === 'ready' ? '' : kind);
  el.querySelector('.txt').textContent = text || { ready: 'LISTO', compiling: 'COMPILANDO', error: 'ERRORES', warn: 'ADVERTENCIAS' }[kind] || kind.toUpperCase();
}

async function compile({ auto = false } = {}) {
  if (!state.project) return;
  cancelAutoCompile();
  if (state.compiling) { state.pendingCompile = true; return; }
  if (!state.files.has(state.project.main)) {
    if (!auto) toast(`No existe el archivo principal «${state.project.main}». Elegí uno con el menú ⋯ de un archivo .tex → «Usar como archivo principal».`, { type: 'error', timeout: 8000 });
    return;
  }
  syncEditors();

  state.compiling = true;
  state.pendingCompile = false;
  state.compileStart = performance.now();
  const btn = $('#btn-compile');
  btn.classList.add('running');
  btn.querySelector('.txt').textContent = 'Detener';
  btn.title = 'Detener la compilación';
  setStatus('compiling');
  $('#compile-overlay').hidden = false;
  $('#pdf-stage').classList.add('stale');
  state.compileTimer = setInterval(() => {
    $('#compile-timer').textContent = ((performance.now() - state.compileStart) / 1000).toFixed(1) + ' s';
  }, 100);

  const engine = state.project.compiler || 'pdflatex';
  try {
    if (settings.server === 'texlivenet') await runTeXLiveNet(engine);
    else await runYtoTech(engine, auto);
  } finally {
    clearInterval(state.compileTimer);
    state.compiling = false;
    state.abort = null;
    btn.classList.remove('running');
    btn.querySelector('.txt').textContent = 'Compilar';
    btn.title = 'Compilar (Ctrl+Enter; Ctrl+S guarda y compila)';
    $('#compile-overlay').hidden = true;
    $('#pdf-stage').classList.remove('stale');
    if (state.pendingCompile) { state.pendingCompile = false; setTimeout(() => compile({ auto: true }), 150); }
  }
}

function cancelCompile() {
  if (state.abort) state.abort.abort();
  state.pendingCompile = false;
}

async function runYtoTech(engine, auto) {
  const projectId = state.project.id;
  const ctrl = new AbortController();
  state.abort = ctrl;
  const timeout = setTimeout(() => ctrl.abort(), 240000);
  let r;
  try {
    r = await compileYtoTech({
      files: state.files, main: state.project.main, engine, haltOnError: settings.haltOnError, signal: ctrl.signal,
      onRetry: (n) => { $('#compile-timer').textContent = `reintento ${n}…`; },
    });
  } finally { clearTimeout(timeout); }
  const secs = (performance.now() - state.compileStart) / 1000;
  if (state.project?.id !== projectId) return; // se cambió de proyecto mientras compilaba

  if (r.ok) {
    try {
      await viewer.load(r.pdf);
    } catch (err) {
      console.error(err);
      setStatus('error');
      return toast('El PDF recibido no se pudo abrir: ' + err.message, { type: 'error' });
    }
    setPdfAvailable(r.pdf);
    $('#pdf-empty').hidden = true;
    $('#pdf-meta').textContent = `${viewer.pageCount} pp · ${formatBytes(r.pdf.length)} · ${secs.toFixed(1)} s`;
    $('#st-compiled').textContent = `compilado ${new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })} · ${secs.toFixed(1)} s`;
    setStatus('ready');
    renderProblems([], '');
    return;
  }

  if (r.errorCode === 'ABORTED') {
    setStatus('ready', 'CANCELADO');
    return;
  }

  if (r.errorCode === 'COMPILATION_ERROR' || r.log) {
    let problems = parseLatexLog(r.log || '', { mainFile: state.project.main });
    problems = problems.concat(parseToolOutput(r.toolLog));
    if (!problems.some(p => p.level === 'error')) {
      problems.unshift({ level: 'error', file: null, line: null, message: r.message || 'La compilación falló.', hint: 'Abrí la pestaña LOG para ver el detalle completo.' });
    }
    renderProblems(problems, (r.log || '') + (r.toolLog ? '\n\n──────── latexmk / biber ────────\n' + r.toolLog : ''));
    setStatus('error');
    $('#st-compiled').textContent = `falló · ${secs.toFixed(1)} s`;
    openLogDrawer('problems');
    // ir al primer error del archivo activo (solo si la compilación fue manual)
    if (!auto) {
      const first = problems.find(p => p.level === 'error' && p.file && state.files.has(p.file));
      if (first && first.file === state.active) editor.gotoLine(first.line, 0, { flash: false });
    }
    return;
  }

  setStatus('error', 'SIN CONEXIÓN');
  renderProblems([{ level: 'error', file: null, line: null, message: r.message, hint: r.errorCode === 'NETWORK' ? 'Verificá tu conexión a internet. Si el servicio YtoTech está caído, cambiá a TeXLive.net en el selector de motor.' : '' }], '');
  if (!auto) {
    toast(r.message, {
      type: 'error', timeout: 12000,
      action: r.errorCode === 'NETWORK' ? { label: 'Usar TeXLive.net', onClick: () => { settings.server = 'texlivenet'; saveSettings(); updateEngineLabels(); showPdfMode(); compile(); } } : null,
    });
  }
}

async function runTeXLiveNet(engine) {
  const frame = $('#pdf-frame');
  showPdfMode();
  $('#pdf-empty').hidden = true;
  const r = await compileTeXLiveNet({ files: state.files, main: state.project.main, engine, iframe: frame });
  const secs = (performance.now() - state.compileStart) / 1000;
  if (!r.ok) {
    setStatus('error');
    return toast(r.message, { type: 'error' });
  }
  setStatus('ready', 'LISTO');
  setPdfAvailable(null, true);
  $('#pdf-meta').textContent = `TeXLive.net · ${secs.toFixed(1)} s`;
  $('#st-compiled').textContent = `compilado ${new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })} (TeXLive.net)`;
  renderProblems([{ level: 'info', file: null, line: null, message: 'TeXLive.net no devuelve la lista de errores: si la compilación falla, el log aparece en lugar del PDF.', hint: 'Para ver los errores con número de línea, usá el servidor YtoTech.' }], '');
  if (r.skippedBinary && !settings.seenTlnetNote) {
    settings.seenTlnetNote = true; saveSettings();
    toast(`TeXLive.net solo acepta archivos de texto: ${r.skippedBinary} imagen(es) se muestran como recuadros. Con YtoTech se incluyen normalmente.`, { type: 'warn', timeout: 10000 });
  }
}

function showPdfMode() {
  const tl = settings.server === 'texlivenet';
  $('#pdf-frame').hidden = !tl;
  $('#pdf-scroll').hidden = tl;
  for (const id of ['#btn-zoom-in', '#btn-zoom-out', '#zoom-label', '#btn-fit-width', '#btn-fit-page', '#btn-pdf-dark']) $(id).disabled = tl;
  document.querySelector('.pager').style.visibility = tl ? 'hidden' : '';
}

function setPdfAvailable(pdf, external = false) {
  if (state.lastPdfUrl) { URL.revokeObjectURL(state.lastPdfUrl); state.lastPdfUrl = null; }
  state.lastPdf = pdf;
  $('#btn-download-pdf').disabled = !pdf && !external;
  $('#btn-pdf-open').disabled = !pdf;
}

function downloadPdf() {
  if (settings.server === 'texlivenet' && !state.lastPdf) return toast('En modo TeXLive.net, descargá el PDF con el botón de descarga del propio visor.', { type: 'info' });
  if (!state.lastPdf) return;
  downloadBlob(new Blob([state.lastPdf], { type: 'application/pdf' }), slug(state.project.name) + '.pdf');
}

function openPdfTab() {
  if (!state.lastPdf) return;
  if (!state.lastPdfUrl) state.lastPdfUrl = URL.createObjectURL(new Blob([state.lastPdf], { type: 'application/pdf' }));
  window.open(state.lastPdfUrl, '_blank', 'noopener');
}

// ================================================================== Problemas / log
function initLogDrawer() {
  const drawer = $('#log-drawer');
  drawer.style.height = settings.logHeight + 'px';
  for (const t of document.querySelectorAll('.log-tab')) {
    t.addEventListener('click', () => {
      if (drawer.classList.contains('collapsed') || !t.classList.contains('active')) openLogDrawer(t.dataset.tab);
      else toggleLogDrawer(false);
    });
  }
  $('#btn-log-toggle').addEventListener('click', () => toggleLogDrawer(drawer.classList.contains('collapsed')));
  makeDraggable($('#log-resizer'), {
    axis: 'y',
    onStart: () => ({ h: drawer.getBoundingClientRect().height }),
    onMove: (dy, e, c) => {
      const hgt = Math.max(80, Math.min(window.innerHeight * 0.7, c.h - dy));
      drawer.style.height = hgt + 'px';
      settings.logHeight = Math.round(hgt);
    },
    onEnd: () => { saveSettings(); editor.resize(); },
  });
}

function toggleLogDrawer(open) {
  $('#log-drawer').classList.toggle('collapsed', !open);
  $('#log-resizer').hidden = !open;
  requestAnimationFrame(() => editor.resize());
}

function openLogDrawer(tab) {
  toggleLogDrawer(true);
  for (const t of document.querySelectorAll('.log-tab')) t.classList.toggle('active', t.dataset.tab === tab);
  $('#problems').hidden = tab !== 'problems';
  $('#raw-log').hidden = tab !== 'raw';
}

function renderProblems(problems, rawLog) {
  state.problems = problems;
  editor.setProblems(problems);
  const errs = problems.filter(p => p.level === 'error').length;
  const warns = problems.filter(p => p.level === 'warning').length;
  const ce = $('#count-errors'), cw = $('#count-warnings');
  ce.textContent = errs; ce.classList.toggle('has', errs > 0);
  cw.textContent = warns; cw.classList.toggle('has', warns > 0);
  $('#raw-log').textContent = rawLog || 'El log completo se muestra cuando la compilación falla (el servidor no lo envía si todo salió bien).';
  const host = $('#problems');
  if (!problems.length) {
    host.replaceChildren(h('div', { class: 'problems-empty' }, icon('check'), 'Sin errores en la última compilación.'));
    return;
  }
  host.replaceChildren(...problems.map(p => {
    const inProject = p.file && state.files.has(p.file);
    const loc = p.file ? `${inProject ? p.file : basename(p.file)}${p.line ? ':' + p.line : ''}` : (p.line ? `línea ${p.line}` : '');
    const el = h('div', { class: 'problem ' + p.level, title: inProject ? 'Ir a la línea' : '' },
      icon(p.level === 'error' ? 'error' : p.level === 'warning' ? 'alert' : 'info'),
      h('div', { class: 'msg' }, p.message),
      h('div', { class: 'loc' }, loc),
      p.hint ? h('div', { class: 'hint' }, '→ ' + p.hint) : null,
      p.context ? h('div', { class: 'ctx' }, p.context) : null,
    );
    el.addEventListener('click', () => {
      const file = inProject ? p.file : (p.line && !p.file && state.files.has(state.project.main) ? state.project.main : null);
      if (file && p.line) { openFile(file); setTimeout(() => editor.gotoLine(p.line), 30); }
    });
    return el;
  }));
}

// ================================================================== Esquema y conteo
function refreshOutline() {
  if (!state.project) { $('#outline').replaceChildren(); return; }
  state.outline = buildOutline(state.files, state.project.main);
  const host = $('#outline');
  if (!state.outline.length) {
    host.replaceChildren(h('div', { class: 'outline-empty' }, 'Sin secciones. Usá \\section{…} para estructurar el documento.'));
    return;
  }
  const counters = [0, 0, 0, 0, 0];
  host.replaceChildren(...state.outline.map((it, i) => {
    const lvl = Math.max(0, it.level - 1);
    let num = '';
    if (!it.star && it.level >= 1 && it.level <= 3) {
      counters[it.level]++;
      for (let k = it.level + 1; k < counters.length; k++) counters[k] = 0;
      num = counters.slice(1, it.level + 1).join('.');
    }
    const el = h('div', { class: `outline-item l${lvl}`, style: { paddingLeft: (10 + lvl * 13) + 'px' }, title: `${it.file}:${it.line}`, dataset: { idx: i } },
      h('span', { class: 'lvl' }, num || '·'), h('span', { class: 't' }, it.title));
    el.addEventListener('click', () => { openFile(it.file); setTimeout(() => editor.gotoLine(it.line), 20); });
    return el;
  }));
  highlightOutline(null);
}
const refreshOutlineSoon = debounce(refreshOutline, 900);

function highlightOutline(line) {
  if (!state.outline.length || !state.active) return;
  if (line == null) { const c = editor.ace.getCursorPosition(); line = c.row + 1; }
  let cur = -1;
  state.outline.forEach((it, i) => { if (it.file === state.active && it.line <= line) cur = i; });
  for (const el of document.querySelectorAll('.outline-item')) el.classList.toggle('current', +el.dataset.idx === cur);
}

function refreshWordCount() {
  if (!state.project || !state.files.has(state.project.main)) { $('#st-words').textContent = '– palabras'; return; }
  const wc = wordCount(state.files, state.project.main);
  $('#st-words').textContent = `${wc.total.toLocaleString('es-AR')} palabras`;
}
const refreshWordCountSoon = debounce(refreshWordCount, 1500);

function showWordCount() {
  if (!state.project || !state.files.has(state.project.main)) return;
  const wc = wordCount(state.files, state.project.main);
  const stat = (v, l, cls = '') => h('div', { class: 'stat ' + cls }, h('div', { class: 'v' }, v.toLocaleString('es-AR')), h('div', { class: 'l' }, l));
  const body = h('div', {},
    h('div', { class: 'stats' }, stat(wc.total, 'Palabras', 'main'), stat(wc.headers, 'En títulos'), stat(wc.captions, 'En epígrafes'), stat(wc.math.inline + wc.math.display, 'Fórmulas')),
    h('div', { class: 'stats' }, stat(wc.figures, 'Figuras'), stat(wc.tables, 'Tablas'), stat(wc.math.display, 'Ecuaciones'), stat(Math.ceil(wc.total / 250), 'Págs. aprox.')),
    h('table', { class: 'wc-table' },
      h('thead', {}, h('tr', {}, h('th', {}, 'ARCHIVO'), h('th', { class: 'n' }, 'PALABRAS'))),
      h('tbody', {}, ...wc.perFile.map(r => h('tr', {}, h('td', {}, r.file), h('td', { class: 'n' }, r.words.toLocaleString('es-AR')))))),
    h('p', { class: 'help-p', style: { marginTop: '12px', fontSize: '12px' } }, 'Cuenta el texto desde \\begin{document}, siguiendo los \\input/\\include. Excluye comandos, fórmulas, código y dibujos TikZ (aproximación similar a texcount).'),
  );
  modal({ title: 'Conteo de palabras', tag: state.project.main, body });
}

// ================================================================== PDF → código
function findInSource({ word, line, spanEl }) {
  const norm = (s) => s.normalize('NFC').replace(/\u00AD/g, '').replace(/[‐‑–—]/g, '-');
  const text = norm(line);
  const words = (text.match(/[\p{L}\p{N}]{2,}/gu) || []);
  if (!words.length) return;
  const clicked = norm(word || '').match(/[\p{L}\p{N}]{2,}/u)?.[0];
  let idx = clicked ? words.findIndex(w => w === clicked) : 0;
  if (idx < 0) idx = 0;
  const esc = (w) => [...w].map(ch => /[A-Za-z0-9]/.test(ch) ? ch : `(?:${ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|\\\\['\`^"~][{]?[A-Za-z][}]?|[{]\\\\['\`^"~][A-Za-z][}])`).join('');
  const gap = '(?:\\s|~|[{}$]|\\\\[A-Za-z]+\\*?\\s*(?:\\{)?|\\\\[,;:! ]){0,8}';
  // Orden de búsqueda: archivos del documento, empezando por el activo
  const order = [];
  if (state.active && state.files.get(state.active)?.kind === 'text') order.push(state.active);
  for (const [p, f] of state.files) if (f.kind === 'text' && ext(p) === 'tex' && !order.includes(p)) order.push(p);
  for (const size of [6, 5, 4, 3, 2, 1]) {
    for (let start = Math.max(0, idx - size + 1); start <= idx; start++) {
      const seq = words.slice(start, start + size);
      if (seq.length < Math.min(size, words.length) || (size === 1 && seq[0].length < 5)) continue;
      const re = new RegExp(seq.map(esc).join(gap), 'u');
      for (const p of order) {
        const src = stripComments(state.files.get(p).content);
        const m = re.exec(src);
        if (m) {
          const lineNo = src.slice(0, m.index).split('\n').length;
          openFile(p);
          setTimeout(() => editor.gotoLine(lineNo, 0), 20);
          flashSpan(spanEl);
          return;
        }
      }
    }
  }
  toast('No se encontró ese texto en el código fuente.', { type: 'info', timeout: 2500 });
}

function flashSpan(span) {
  if (!span) return;
  const page = span.closest('.pdf-page');
  const r = span.getBoundingClientRect(), pr = page.getBoundingClientRect();
  const f = h('div', { class: 'flash', style: { left: (r.left - pr.left - 2) + 'px', top: (r.top - pr.top - 1) + 'px', width: (r.width + 4) + 'px', height: (r.height + 2) + 'px' } });
  page.append(f);
  setTimeout(() => f.remove(), 1500);
}

// ================================================================== Barra del PDF
function initPdfToolbar() {
  $('#btn-zoom-in').addEventListener('click', () => viewer.zoomBy(1));
  $('#btn-zoom-out').addEventListener('click', () => viewer.zoomBy(-1));
  $('#btn-fit-width').addEventListener('click', () => viewer.setZoom('page-width'));
  $('#btn-fit-page').addEventListener('click', () => viewer.setZoom('page-fit'));
  $('#zoom-label').addEventListener('click', (e) => openMenu(e.currentTarget, [
    { label: 'Ajustar al ancho', onClick: () => viewer.setZoom('page-width') },
    { label: 'Página completa', onClick: () => viewer.setZoom('page-fit') },
    'sep',
    ...[0.5, 0.75, 1, 1.25, 1.5, 2, 3].map(z => ({ label: Math.round(z * 100) + '%', onClick: () => viewer.setZoom(z) })),
  ]));
  $('#btn-pdf-dark').addEventListener('click', () => {
    settings.pdfInvert = !settings.pdfInvert; saveSettings();
    $('#pdf-stage').classList.toggle('invert', settings.pdfInvert);
    $('#btn-pdf-dark').classList.toggle('active', settings.pdfInvert);
  });
  $('#btn-pdf-open').addEventListener('click', openPdfTab);
  const pi = $('#page-input');
  pi.addEventListener('keydown', (e) => { if (e.key === 'Enter') { viewer.goToPage(parseInt(pi.value, 10)); pi.blur(); } });
  pi.addEventListener('focus', () => pi.select());
  for (const b of document.querySelectorAll('#editor-toolbar button')) {
    b.addEventListener('click', () => editor.toolbar(b.dataset.cmd, b));
  }
}

// ================================================================== Atajos globales
function initShortcuts() {
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && (e.key === 's' || e.key === 'S' || e.key === 'Enter')) {
      e.preventDefault();
      if (document.querySelector('.modal-backdrop')) return;
      if (e.key === 'Enter') compile(); else saveAndCompile();
    } else if (e.altKey && ['1', '2', '3'].includes(e.key)) {
      e.preventDefault();
      setView({ 1: 'code', 2: 'split', 3: 'pdf' }[e.key]);
    } else if (e.key === 'F1') {
      e.preventDefault(); showHelp();
    } else if (mod && e.shiftKey && (e.key === 'E' || e.key === 'e')) {
      e.preventDefault(); toggleSidebar();
    } else if (e.key === 'Escape' && transformerOpen() && !document.querySelector('.modal-backdrop') && !(e.target.closest && e.target.closest('.ace_search'))) {
      e.preventDefault(); closeTransformer();
    }
  });
  window.addEventListener('hashchange', () => {
    if (location.hash === '#transformador') openTransformer(); else if (transformerOpen()) closeTransformer();
  });
}

// ================================================================== Transformador a LaTeX
function initTransformerSection() {
  initTransformer({
    getOptions: () => settings.transformer,
    setOptions: (o) => { settings.transformer = o; saveSettings(); },
    isDark: () => settings.theme === 'dark',
    hasProject: () => !!state.project,
    projectTexts: () => { syncEditors(); return [...state.files.values()].filter(f => f.kind === 'text' && /\.(tex|sty|cls|ltx)$/i.test(f.path)).map(f => f.content || ''); },
    activeFile: () => { const f = state.project && state.active && state.files.get(state.active); return f && f.kind === 'text' && /\.tex$/i.test(f.path) ? f.path : null; },
    insertText: insertAtCursor,
    addPreamble,
    addTextFile,
    addBinaryFile,
    uniquePath,
    normalizePath,
    fileExists: (p) => state.files.has(p),
    hasDir: (d) => [...state.files.keys()].some(k => k.startsWith(d + '/')),
    onToggle: (open) => {
      $('#btn-transform').classList.toggle('active', open);
      if (!open) requestAnimationFrame(() => { editor.resize(); if (state.active && state.files.get(state.active)?.kind === 'text') editor.focus(); });
    },
  });
}

/**
 * Inserta un bloque en el archivo activo, donde está el cursor, en líneas propias.
 * Si el cursor está en el preámbulo o después de \end{document}, ofrece insertarlo antes de \end{document}.
 * Devuelve {path, line} o null si se canceló.
 */
async function insertAtCursor(text) {
  const path = state.active;
  const f = path && state.files.get(path);
  if (!f || f.kind !== 'text' || editor.path !== path) return null;
  const ed = editor.ace;
  const doc = ed.session.doc;
  let pos = ed.getCursorPosition();
  const lines = doc.getAllLines();
  const begin = lines.findIndex(l => /^\s*\\begin\{document\}/.test(l));
  const end = lines.findIndex(l => /^\s*\\end\{document\}/.test(l));
  if ((begin >= 0 && pos.row <= begin) || (end >= 0 && pos.row >= end)) {
    if (end < 0) { toast('El cursor está en el preámbulo: movelo dentro del documento (después de \\begin{document}).', { type: 'warn', timeout: 6000 }); return null; }
    const where = begin >= 0 && pos.row <= begin ? 'en el preámbulo (antes de \\begin{document})' : 'después de \\end{document}';
    const ok = await confirmDialog('Insertar en el documento', `El cursor está ${where}: ahí el texto no aparece en el PDF. ¿Insertarlo al final del documento, justo antes de \\end{document}?`, { okLabel: 'Insertar al final' });
    if (!ok) return null;
    pos = { row: end, column: 0 };
  }
  const line = doc.getLine(pos.row);
  if (!line.slice(0, pos.column).trim()) pos = { row: pos.row, column: 0 };
  const before = line.slice(0, pos.column), after = line.slice(pos.column);
  let pre = '';
  if (before.trim()) pre = '\n\n';
  else if (pos.row > 0 && doc.getLine(pos.row - 1).trim()) pre = '\n';
  const post = after.trim() ? '\n' : '';
  const block = pre + text.replace(/\n*$/, '\n') + post;
  const endPos = ed.session.insert(pos, block);
  ed.selection.moveTo(endPos.row, endPos.column);
  const first = pos.row + (pre.match(/\n/g) || []).length + 1;
  ed.scrollToLine(first - 1, true, false, () => {});
  return { path, line: first };
}

/** Agrega líneas al preámbulo (antes de \begin{document}). Devuelve el archivo modificado. */
function addPreamble(lines) {
  if (!state.project || !lines.length) return null;
  syncEditors();
  const has = (f) => f && f.kind === 'text' && /^[ \t]*\\begin\{document\}/m.test(f.content || '');
  let target = state.files.get(state.project.main);
  if (!has(target)) target = [...state.files.values()].find(has);
  if (!target) return null;
  const block = '% Paquetes agregados por el Transformador a LaTeX\n' + lines.join('\n') + '\n';
  const session = editor.sessions.get(target.path);
  if (session) {
    const row = session.doc.getAllLines().findIndex(l => /^\s*\\begin\{document\}/.test(l));
    session.insert({ row, column: 0 }, block);
    if (editor.path !== target.path) { target.content = session.getValue(); target.size = target.content.length; markDirty(target.path); renderTabs(); }
  } else {
    const idx = target.content.search(/^[ \t]*\\begin\{document\}/m);
    target.content = target.content.slice(0, idx) + block + target.content.slice(idx);
    target.size = target.content.length;
    markDirty(target.path);
    renderTabs();
  }
  refreshOutlineSoon();
  return target.path;
}

function addTextFile(path, content) {
  state.files.set(path, { path, kind: 'text', content, size: content.length });
  const dir = dirname(path);
  if (dir && state.files.has(dir + '/')) state.files.delete(dir + '/');
  markDirty(path);
  expandTo(path);
  openFile(path);
  renderTree();
  persistProject();
  return path;
}

function addBinaryFile(path, blob) {
  path = uniquePath(normalizePath(path));
  state.files.set(path, { path, kind: 'binary', content: blob, size: blob.size });
  const dir = dirname(path);
  if (dir && state.files.has(dir + '/')) state.files.delete(dir + '/');
  markDirty(path);
  expandTo(path);
  renderTree();
  return path;
}

// ================================================================== Ajustes y ayuda
function showSettings() {
  const sel = (opts, value, onChange) => {
    const s = h('select', {}, ...opts.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value) }, l)));
    s.addEventListener('change', () => onChange(s.value));
    return s;
  };
  const check = (value, onChange) => {
    const c = h('input', { type: 'checkbox', checked: value, style: { width: '18px', height: '18px', accentColor: 'var(--accent)' } });
    c.addEventListener('change', () => onChange(c.checked));
    return c;
  };
  const row = (title, sub, control) => h('div', { class: 'field row' }, h('div', { class: 'txt' }, h('b', {}, title), sub ? h('span', {}, sub) : null), control);
  const serverCards = h('div', { class: 'radio-cards' }, ...Object.values(SERVERS).map(s => {
    const c = h('label', { class: 'radio-card' + (settings.server === s.id ? ' selected' : '') }, h('input', { type: 'radio', name: 'srv' }), h('b', {}, s.name), h('span', {}, s.description));
    c.addEventListener('click', () => { settings.server = s.id; saveSettings(); updateEngineLabels(); showPdfMode(); serverCards.querySelectorAll('.radio-card').forEach(x => x.classList.toggle('selected', x === c)); });
    return c;
  }));
  let sctx = null;
  const later = (fn) => () => { if (sctx) sctx.close(null); setTimeout(fn, 0); };
  const btn = (label, onClick, disabled = false) => h('button', { class: 'btn', type: 'button', onclick: onClick, disabled }, label);
  const user = drive.currentUser();
  const configured = drive.isConfigured();
  const folder = settings.driveFolder;
  const body = h('div', {},
    h('div', { class: 'help-section' }, 'COMPILACIÓN'),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Servidor'), serverCards),
    row('Detener en el primer error', 'Muestra los errores con su línea y conserva el último PDF válido. Si lo desactivás, el PDF se genera igual (sin lista de errores).', check(settings.haltOnError, v => { settings.haltOnError = v; saveSettings(); })),
    row('Demora de la compilación automática', 'Tiempo sin escribir antes de recompilar (interruptor AUTO).', sel([[1500, '1,5 s'], [2500, '2,5 s'], [4000, '4 s'], [6000, '6 s']], settings.autoDelay, v => { settings.autoDelay = +v; saveSettings(); })),
    h('div', { class: 'help-section' }, 'EDITOR'),
    row('Tamaño de letra', null, sel([[12, '12 px'], [13, '13 px'], [14, '14 px'], [15, '15 px'], [16, '16 px'], [18, '18 px']], settings.fontSize, v => { settings.fontSize = +v; saveSettings(); editor.setFontSize(+v); })),
    row('Ajuste de línea', 'Las líneas largas se muestran en varias filas.', check(settings.wrap, v => { settings.wrap = v; saveSettings(); editor.setWrap(v); })),
    row('Modo de teclado', null, sel([['default', 'Normal'], ['vim', 'Vim']], settings.keyboard, v => { settings.keyboard = v; saveSettings(); editor.setKeyboard(v); })),
    row('Tema', null, sel([['dark', 'Oscuro'], ['light', 'Claro']], settings.theme, v => { settings.theme = v; saveSettings(); applyTheme(); })),
    h('div', { class: 'help-section' }, 'GOOGLE DRIVE'),
    row('Cuenta',
      drive.hasToken() ? `Conectado como ${user?.email || 'cuenta de Google'}` : (configured ? 'Sin conectar: se conecta al abrir o guardar.' : 'Falta configurar la conexión.'),
      drive.hasToken()
        ? btn('Desconectar', () => { drive.signOut(); if (sctx) sctx.close(null); toast('Se cerró la sesión de Google en esta pestaña.', { type: 'info' }); })
        : btn('Conectar', later(() => ensureDriveSession()), !configured)),
    row('Carpeta de los proyectos',
      folder ? `${folder.name}${folder.account ? ' · ' + folder.account : ''}` : 'Sin elegir (se pide al guardar por primera vez).',
      btn('Cambiar…', later(async () => { if (await ensureDriveSession()) { try { await ensureFolder({ change: true }); } catch (err) { handleDriveError(err); } } }), !configured)),
    row('Guardado automático', 'Además de Ctrl+S, guarda solo en Drive cuando hay cambios (proyectos que ya están en Drive, con la sesión abierta).',
      sel([[0, 'Desactivado'], [2, 'Cada 2 min'], [5, 'Cada 5 min'], [10, 'Cada 10 min']], settings.driveAutosave, v => { settings.driveAutosave = +v; saveSettings(); })),
    row('Datos de Google Cloud',
      configured ? (drive.canPick() ? 'ID de cliente, clave de API y número de proyecto cargados.' : 'Falta la clave de API o el número de proyecto (para elegir carpetas y archivos).') : 'ID de cliente, clave de API y número de proyecto.',
      btn('Editar…', later(showDriveSetup))),
    row('Copia en la PC', 'Descarga el proyecto como .zip (el mismo formato que en Drive).', h('button', { class: 'btn', type: 'button', onclick: exportZip, disabled: !state.project }, icon('zip'), 'Descargar .zip')),
  );
  modal({ title: 'Ajustes', tag: 'CONFIGURACIÓN', body, onOpen: (ctx) => { sctx = ctx; } });
}

function showHelp() {
  const k = (...keys) => h('span', {}, ...keys.flatMap((x, i) => [i ? ' + ' : '', h('kbd', {}, x)]));
  const row = (label, keys) => h('div', {}, h('span', {}, label), keys);
  const body = h('div', {},
    h('div', { class: 'help-section' }, 'ATAJOS DE TECLADO'),
    h('div', { class: 'help-grid' },
      row('Guardar en Drive y compilar', k('Ctrl', 'S')), row('Solo compilar', k('Ctrl', 'Enter')),
      row('Negrita', k('Ctrl', 'B')), row('Cursiva / énfasis', k('Ctrl', 'I')),
      row('Comentar líneas', k('Ctrl', '/')), row('Buscar / reemplazar', k('Ctrl', 'F')),
      row('Autocompletar', k('Ctrl', 'Espacio')), row('Expandir fragmento', h('span', {}, h('code', {}, 'fig'), ' + ', h('kbd', {}, 'Tab'))),
      row('Vista código / dividida / PDF', k('Alt', '1·2·3')), row('Mostrar/ocultar panel', k('Ctrl', 'Shift', 'E')),
      row('Zoom del PDF', k('Ctrl', 'rueda')), row('Ayuda', k('F1')),
    ),
    h('div', { class: 'help-section' }, 'FRAGMENTOS (escribí el nombre y presioná Tab)'),
    h('p', { class: 'help-p' }, ...['fig', 'tab', 'eq', 'ali', 'item', 'enum', 'sec', 'sub', 'code', 'plot'].flatMap((s, i) => [i ? ' ' : '', h('code', {}, s)]), ' — figura, tabla, ecuación, ecuaciones alineadas, listas, sección, subsección, código y gráfico pgfplots.'),
    h('div', { class: 'help-section' }, 'CÓMO FUNCIONA'),
    h('p', { class: 'help-p' }, 'Los proyectos se guardan en tu ', h('b', {}, 'Google Drive'), ', en la carpeta que elijas (por ejemplo Mi unidad › UTN), como un archivo ', h('b', {}, 'Nombre.zip'), '. La primera vez que guardás se crea el .zip; después, cada ', h('kbd', {}, 'Ctrl'), '+', h('kbd', {}, 'S'), ' o el botón ', h('b', {}, 'Guardar'), ' lo reescribe. El botón ', h('b', {}, 'Abrir'), ' lista los proyectos de esa carpeta.'),
    h('p', { class: 'help-p' }, 'AeroTeX no guarda proyectos en el navegador: lo que no guardes en Drive se pierde al cerrar la pestaña (el navegador te avisa). El punto ámbar en ', h('b', {}, 'Guardar'), ' indica cambios sin guardar. Dentro del .zip va un índice ', h('code', {}, 'aerotex.json'), ' con el archivo principal y una huella de cada archivo; el .zip también se puede subir a Overleaf o compilar con TeX Live en una PC.'),
    h('p', { class: 'help-p' }, 'Al compilar, los archivos se envían a un servidor TeX Live público y gratuito (', h('b', {}, 'YtoTech'), '; respaldo: ', h('b', {}, 'TeXLive.net'), '). No hay límites de palabras ni de tiempo de la cuenta: solo un límite de frecuencia de algunas solicitudes por segundo.'),
    h('p', { class: 'help-p' }, 'Hacé ', h('b', {}, 'doble clic sobre el texto del PDF'), ' para saltar a esa parte del código. Pegá capturas de pantalla con ', h('kbd', {}, 'Ctrl'), '+', h('kbd', {}, 'V'), ' dentro del editor: se guardan en el proyecto y se inserta la figura.'),
    h('div', { class: 'help-section' }, 'TRANSFORMADOR A LATEX'),
    h('p', { class: 'help-p' }, 'Botón ', h('b', {}, 'A LaTeX'), ' (arriba): pegá con ', h('kbd', {}, 'Ctrl'), '+', h('kbd', {}, 'V'), ' lo que copiaste de Word, Google Docs, Excel, Hojas de cálculo o una página web y obtené el código LaTeX con el mismo formato: títulos, negrita y cursiva, listas, tablas con celdas combinadas, ecuaciones de Word, notas al pie y enlaces. También acepta texto plano o Markdown.'),
    h('p', { class: 'help-p' }, 'En la pestaña ', h('b', {}, 'Imagen de tabla'), ' pegá una captura de una tabla: el texto se reconoce en tu navegador y se arma la tabla, que podés corregir celda por celda. ', h('b', {}, 'Insertar en el documento'), ' lo pone donde estaba el cursor y agrega al preámbulo los paquetes que falten.'),
    h('div', { class: 'help-section' }, 'ERRORES FRECUENTES'),
    h('p', { class: 'help-p' }, 'Cada error de la lista muestra el archivo y la línea (clic para ir) y una explicación en castellano. Corregí siempre el ', h('b', {}, 'primer'), ' error: los siguientes suelen ser consecuencia de ese.'),
  );
  modal({ title: 'Ayuda', tag: 'AEROTEX v1.2', body, wide: true });
}

main().catch((err) => {
  console.error(err);
  toast('Error al iniciar AeroTeX: ' + err.message, { type: 'error', timeout: 0 });
});

void escapeHtml; void closeMenu;
