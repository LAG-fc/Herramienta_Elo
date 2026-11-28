// =========================================================================
//  AeroTeX — aplicación principal
//  Editor LaTeX en el navegador con vista previa del PDF.
//  Todo el proyecto se guarda localmente (IndexedDB); la compilación se
//  hace en un servicio TeX Live en la nube (ver compiler.js).
// =========================================================================
import { h, icon, toast, openMenu, closeMenu, modal, promptText, confirmDialog, makeDraggable, downloadBlob, formatBytes, debounce, escapeHtml } from './ui.js';
import { store, newId } from './db.js';
import { Editor } from './editor.js';
import { PdfViewer } from './pdfview.js';
import { compileYtoTech, compileTeXLiveNet, SERVERS, ENGINES } from './compiler.js';
import { parseLatexLog, parseToolOutput } from './logparser.js';
import { buildOutline, wordCount, ext, basename, dirname, isTextPath, IMAGE_EXTENSIONS, stripComments } from './latex-tools.js';
import { loadCatalog, loadTemplateFiles, templateThumb } from './templates.js';

const $ = (sel) => document.querySelector(sel);

// ------------------------------------------------------------------ Ajustes
const DEFAULTS = {
  theme: 'dark', fontSize: 14, wrap: true, keyboard: 'default',
  autoCompile: false, autoDelay: 2500, server: 'ytotech', haltOnError: true,
  pdfInvert: false, view: 'split', splitPct: 50, sidebarW: 250, sidebar: true,
  logHeight: 200, outlinePct: 40, lastProject: null, seenTlnetNote: false,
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
  dirty: new Set(),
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
  const persistent = await store.init();
  editor = new Editor($('#editor'), {
    getFiles: () => state.files,
    onChange: onEditorChange,
    onCursor: (ln, col) => { $('#st-cursor').textContent = `Ln ${ln}, Col ${col}`; highlightOutline(ln); },
    onSave: () => { saveNow(); compile(); },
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
  updateEngineLabels();

  if (!persistent) toast('Este navegador no permite guardar datos (¿modo incógnito?). Los proyectos se perderán al cerrar la pestaña: exportalos en .zip.', { type: 'warn', timeout: 12000 });

  const projects = await store.listProjects();
  const last = projects.find(p => p.id === settings.lastProject) || projects[0];
  if (last) await openProject(last.id);
  else await showTemplateGallery({ firstRun: true });

  window.addEventListener('beforeunload', (e) => {
    if (state.dirty.size) { saveNow(); e.preventDefault(); e.returnValue = ''; }
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });
}

// ================================================================== Tema y diseño
function applyTheme() {
  document.documentElement.dataset.theme = settings.theme;
  if (editor) editor.setTheme(settings.theme === 'dark');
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
  $('#btn-compile').addEventListener('click', () => state.compiling ? cancelCompile() : (saveNow(), compile()));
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
      onClick: () => { if (!state.project) return; state.project.compiler = e.id; persistProject(); updateEngineLabels(); }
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
async function openProject(id) {
  await saveNow();
  const p = await store.getProject(id);
  if (!p) return;
  const recs = await store.listFiles(id);
  state.project = p;
  state.files = new Map();
  for (const r of recs) state.files.set(r.path, { path: r.path, kind: r.kind, content: r.content, size: r.kind === 'binary' ? r.content.size : (r.content || '').length });
  state.dirty.clear();
  state.problems = [];
  state.expanded = new Set(p.expanded || dirsOf(recs.map(r => r.path)).filter(d => d.split('/').length <= 1));
  for (const s of [...editor.sessions.keys()]) editor.closeSession(s);
  state.tabs = (p.openTabs || []).filter(t => state.files.has(t));
  state.active = null;
  settings.lastProject = id; saveSettings();
  $('#project-name').textContent = p.name;
  document.title = `${p.name} · AeroTeX`;
  updateEngineLabels();
  renderProblems([], '');
  viewer.clear();
  setPdfAvailable(null);
  $('#pdf-empty').hidden = false;
  $('#pdf-meta').textContent = 'sin compilar';
  $('#st-compiled').textContent = '—';
  setStatus('ready');
  showPdfMode();
  const toOpen = (p.activePath && state.files.has(p.activePath)) ? p.activePath : (state.files.has(p.main) ? p.main : [...state.files.keys()].find(k => ext(k) === 'tex'));
  if (toOpen) openFile(toOpen); else renderTabs();
  renderTree();
  refreshOutline();
  refreshWordCount();
  // Primera compilación automática para ver el PDF de inmediato
  if (state.files.has(p.main)) compile();
}

async function persistProject() {
  if (!state.project) return;
  state.project.updated = Date.now();
  state.project.openTabs = state.tabs;
  state.project.activePath = state.active;
  state.project.expanded = [...state.expanded];
  await store.putProject(state.project);
}

async function createProject(name, files, { main = 'main.tex', compiler = 'pdflatex' } = {}) {
  const id = newId();
  const now = Date.now();
  const project = { id, name, main, compiler, created: now, updated: now, openTabs: [main], activePath: main };
  await store.putProject(project);
  await store.putFiles(files.map(f => ({ projectId: id, path: f.path, kind: f.kind, content: f.content })));
  return id;
}

function dirsOf(paths) {
  const set = new Set();
  for (const p of paths) {
    const parts = p.replace(/\/$/, '').split('/');
    for (let i = 1; i < parts.length; i++) set.add(parts.slice(0, i).join('/'));
  }
  return [...set];
}

async function projectMenu(anchor) {
  const projects = await store.listProjects();
  const fmt = (t) => new Date(t).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  openMenu(anchor, [
    { header: 'MIS PROYECTOS' },
    ...projects.map(p => ({ label: p.name, sub: 'modificado ' + fmt(p.updated), checked: p.id === state.project?.id, onClick: () => p.id !== state.project?.id && openProject(p.id) })),
    'sep',
    { label: 'Nuevo proyecto desde plantilla…', icon: 'plus', onClick: () => showTemplateGallery() },
    { label: 'Importar proyecto (.zip)…', icon: 'upload', onClick: () => $('#zip-input').click() },
    'sep',
    { label: 'Exportar proyecto (.zip)', icon: 'zip', onClick: exportZip, disabled: !state.project },
    { label: 'Renombrar proyecto…', icon: 'edit', onClick: renameProject, disabled: !state.project },
    { label: 'Duplicar proyecto', icon: 'copy', onClick: duplicateProject, disabled: !state.project },
    { label: 'Eliminar proyecto…', icon: 'trash', danger: true, onClick: deleteProject, disabled: !state.project },
  ]);
}

async function showTemplateGallery({ firstRun = false } = {}) {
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
  const intro = firstRun
    ? h('p', { class: 'help-p' }, 'Bienvenido/a a ', h('b', {}, 'AeroTeX'), ': escribí LaTeX a la izquierda y mirá el PDF a la derecha, sin límites de compilación. Los proyectos se guardan en este navegador. Elegí una plantilla para empezar:')
    : h('p', { class: 'help-p' }, 'Elegí una plantilla. Podés modificar todo después.');
  const body = h('div', {}, intro, grid, h('div', { class: 'field', style: { marginTop: '16px' } }, h('label', {}, 'Nombre del proyecto'), nameInput));
  let box;
  const result = await modal({
    title: 'Nuevo proyecto', tag: 'PLANTILLAS', body, wide: true, dismissable: !firstRun,
    onOpen: (ctx) => { box = ctx.box; },
    actions: [
      ...(firstRun ? [] : [{ label: 'Cancelar', value: null }]),
      { label: 'Crear proyecto', primary: true, getValue: () => ({ tpl: selected, name: nameInput.value.trim() || selected.name }) },
    ],
  });
  if (!result) return;
  try {
    const files = await loadTemplateFiles(result.tpl);
    const id = await createProject(result.name, files, { main: result.tpl.main, compiler: result.tpl.compiler });
    await openProject(id);
    if (firstRun) setTimeout(() => toast('Consejo: Ctrl+S compila. Con el interruptor AUTO se recompila solo al dejar de escribir.', { type: 'info', timeout: 8000 }), 1200);
  } catch (err) {
    console.error(err);
    toast('No se pudo cargar la plantilla: ' + err.message, { type: 'error', timeout: 8000 });
    if (firstRun) showTemplateGallery({ firstRun });
  }
}

function suggestName(tpl) {
  const base = { 'utn-frh-informe': 'Informe técnico', 'utn-frh-tp': 'Trabajo práctico', 'documento-en-blanco': 'Documento' }[tpl.id] || tpl.name;
  return `${base} ${new Date().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })}`;
}

async function renameProject() {
  const name = await promptText('Renombrar proyecto', 'Nombre', state.project.name);
  if (!name) return;
  state.project.name = name;
  $('#project-name').textContent = name;
  document.title = `${name} · AeroTeX`;
  await persistProject();
}

async function duplicateProject() {
  await saveNow();
  const files = [...state.files.values()].map(f => ({ path: f.path, kind: f.kind, content: f.content }));
  const id = await createProject(state.project.name + ' (copia)', files, { main: state.project.main, compiler: state.project.compiler });
  await openProject(id);
  toast('Proyecto duplicado.', { type: 'ok' });
}

async function deleteProject() {
  const ok = await confirmDialog('Eliminar proyecto', `¿Eliminar «${state.project.name}» y todos sus archivos? Esta acción no se puede deshacer. Si querés conservar una copia, exportalo antes en .zip.`, { okLabel: 'Eliminar', danger: true });
  if (!ok) return;
  await store.deleteProject(state.project.id);
  state.project = null;
  const projects = await store.listProjects();
  if (projects.length) await openProject(projects[0].id);
  else { state.files = new Map(); renderTree(); await showTemplateGallery({ firstRun: true }); }
}

// ---------------------------------------------------------------- ZIP
async function exportZip() {
  await saveNow();
  /* global JSZip */
  const zip = new JSZip();
  for (const f of state.files.values()) {
    if (f.kind === 'folder') zip.folder(f.path.replace(/\/$/, ''));
    else zip.file(f.path, f.content);
  }
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  downloadBlob(blob, slug(state.project.name) + '.zip');
}

async function importZip(file) {
  try {
    const zip = await JSZip.loadAsync(file);
    let entries = Object.values(zip.files).filter(e => !e.dir && !/(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db)/.test(e.name));
    if (!entries.length) return toast('El .zip está vacío.', { type: 'warn' });
    // Si todo está dentro de una única carpeta raíz, se quita ese nivel
    const firstSeg = entries[0].name.split('/')[0];
    if (entries.every(e => e.name.startsWith(firstSeg + '/'))) entries = entries.map(e => Object.assign(Object.create(e), { _name: e.name.slice(firstSeg.length + 1) }));
    const files = [];
    for (const e of entries) {
      const path = normalizePath(e._name || e.name);
      if (!path) continue;
      if (isTextPath(path)) files.push({ path, kind: 'text', content: await e.async('string') });
      else files.push({ path, kind: 'binary', content: new Blob([await e.async('uint8array')], { type: mimeFor(path) }) });
    }
    const main = files.find(f => f.path === 'main.tex')?.path
      || files.find(f => ext(f.path) === 'tex' && /\\documentclass/.test(f.content) && !f.path.includes('/'))?.path
      || files.find(f => ext(f.path) === 'tex' && /\\documentclass/.test(f.content))?.path
      || files.find(f => ext(f.path) === 'tex')?.path || 'main.tex';
    const id = await createProject(file.name.replace(/\.zip$/i, ''), files, { main, compiler: guessCompiler(files.find(f => f.path === main)?.content || '') });
    await openProject(id);
    toast(`Proyecto importado: ${files.length} archivos. Archivo principal: ${main}`, { type: 'ok' });
  } catch (err) {
    console.error(err);
    toast('No se pudo leer el .zip: ' + err.message, { type: 'error' });
  }
}

function guessCompiler(src) {
  const m = src.match(/%\s*!TeX\s+(?:TS-)?program\s*=\s*(\w+)/i);
  if (m && ENGINES[m[1].toLowerCase()]) return m[1].toLowerCase();
  if (/\\usepackage(\[[^\]]*\])?\{(fontspec|polyglossia|unicode-math)\}/.test(src)) return 'xelatex';
  return 'pdflatex';
}

const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'proyecto';

function mimeFor(path) {
  return { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', pdf: 'application/pdf', bmp: 'image/bmp', eps: 'application/postscript' }[ext(path)] || 'application/octet-stream';
}

// ================================================================== Archivos
function normalizePath(p) {
  p = String(p).trim().replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/^\.?\//, '').replace(/\/$/, '');
  if (!p) return '';
  const parts = p.split('/');
  if (parts.some(s => !s || s === '.' || s === '..' || /[<>:"|?*\u0000-\u001f]/.test(s))) return '';
  return parts.join('/');
}

function initSidebar() {
  $('#btn-new-file').addEventListener('click', () => newFile(state.selectedDir));
  $('#btn-new-folder').addEventListener('click', () => newFolder(state.selectedDir));
  $('#btn-upload').addEventListener('click', () => { uploadTarget = state.selectedDir; $('#file-input').click(); });
  $('#file-input').addEventListener('change', (e) => { uploadFiles([...e.target.files], uploadTarget); e.target.value = ''; });
  $('#zip-input').addEventListener('change', (e) => { if (e.target.files[0]) importZip(e.target.files[0]); e.target.value = ''; });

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
  if (!state.files.size) tree.append(h('div', { class: 'outline-empty' }, 'Proyecto vacío.'));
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
  const name = await promptText('Nuevo archivo', 'Nombre (con extensión)', dir ? dir + '/seccion.tex' : 'seccion.tex', {
    help: 'Podés incluir carpetas: secciones/06-anexo.tex. Para incluirlo en el documento usá \\input{secciones/06-anexo}.',
    validate: (v) => !normalizePath(v) ? 'Nombre inválido.' : state.files.has(normalizePath(v)) ? 'Ya existe un archivo con ese nombre.' : '',
  });
  if (!name) return;
  const path = normalizePath(name);
  const content = ext(path) === 'tex' ? `% ${basename(path)}\n\\section{${basename(path).replace(/\.tex$/, '').replace(/^\d+[-_]/, '').replace(/[-_]/g, ' ')}}\n\n` : '';
  const f = { path, kind: isTextPath(path) ? 'text' : 'text', content, size: content.length };
  state.files.set(path, f);
  await store.putFile({ projectId: state.project.id, path, kind: f.kind, content });
  expandTo(path);
  openFile(path);
  renderTree();
}

async function newFolder(dir = '') {
  const name = await promptText('Nueva carpeta', 'Nombre', dir ? dir + '/carpeta' : 'figuras', {
    validate: (v) => !normalizePath(v) ? 'Nombre inválido.' : '',
  });
  if (!name) return;
  const path = normalizePath(name);
  if ([...state.files.keys()].some(k => k === path + '/' || k.startsWith(path + '/'))) { state.expanded.add(path); renderTree(); return; }
  state.files.set(path + '/', { path: path + '/', kind: 'folder', content: '', size: 0 });
  await store.putFile({ projectId: state.project.id, path: path + '/', kind: 'folder', content: '' });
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
    recs.push({ projectId: state.project.id, path, kind: f.kind, content: f.content });
    count++;
    expandTo(path);
  }
  if (!recs.length) return;
  // Quitar marcador de carpeta vacía si ahora tiene contenido
  if (dir && state.files.has(dir + '/')) { state.files.delete(dir + '/'); await store.deleteFiles(state.project.id, [dir + '/']); }
  await store.putFiles(recs);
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
  await store.putFile({ projectId: state.project.id, path, kind: 'binary', content: blob });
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
  await saveNow();
  await store.moveFiles(state.project.id, moves);
  for (const { from, to } of moves) {
    const f = state.files.get(from);
    state.files.delete(from);
    state.files.set(to, { ...f, path: to });
    editor.renameSession(from, to);
    state.tabs = state.tabs.map(t => t === from ? to : t);
    if (state.active === from) state.active = to;
    if (state.project.main === from) state.project.main = to;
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
  await store.deleteFiles(state.project.id, victims);
  for (const v of victims) {
    state.files.delete(v);
    state.dirty.delete(v);
    editor.closeSession(v);
    state.tabs = state.tabs.filter(t => t !== v);
  }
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
  await store.putFile({ projectId: state.project.id, path: to, kind: f.kind, content: f.content });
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
  await persistProject();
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

// ---------------------------------------------------------------- Guardado
function onEditorChange(path, value) {
  const f = state.files.get(path);
  if (!f) return;
  f.content = value;
  f.size = value.length;
  if (!state.dirty.has(path)) { state.dirty.add(path); renderTabs(); }
  $('#st-saved').textContent = 'sin guardar';
  saveSoon();
  refreshOutlineSoon();
  refreshWordCountSoon();
  if (settings.autoCompile) scheduleAutoCompile();
}

const saveSoon = debounce(() => saveNow(), 700);

async function saveNow() {
  saveSoon.cancel();
  if (!state.project || !state.dirty.size) return;
  const paths = [...state.dirty];
  state.dirty.clear();
  const recs = paths.filter(p => state.files.has(p)).map(p => {
    const f = state.files.get(p);
    return { projectId: state.project.id, path: p, kind: f.kind, content: f.content };
  });
  try {
    await store.putFiles(recs);
    await persistProject();
    const t = new Date();
    $('#st-saved').textContent = 'guardado ' + t.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
  } catch (err) {
    for (const p of paths) state.dirty.add(p);
    console.error(err);
    $('#st-saved').textContent = '⚠ error al guardar';
    toast('No se pudo guardar en el navegador: ' + err.message + '. Exportá el proyecto en .zip para no perder cambios.', { type: 'error', timeout: 10000 });
  }
  renderTabs();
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
  // Sincronizar el contenido del editor
  for (const [p, s] of editor.sessions) { const f = state.files.get(p); if (f && f.kind === 'text') f.content = s.getValue(); }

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
    btn.title = 'Compilar (Ctrl+S / Ctrl+Enter)';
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
      saveNow(); compile();
    } else if (e.altKey && ['1', '2', '3'].includes(e.key)) {
      e.preventDefault();
      setView({ 1: 'code', 2: 'split', 3: 'pdf' }[e.key]);
    } else if (e.key === 'F1') {
      e.preventDefault(); showHelp();
    } else if (mod && e.shiftKey && (e.key === 'E' || e.key === 'e')) {
      e.preventDefault(); toggleSidebar();
    }
  });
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
  const usage = h('span', {}, 'calculando…');
  store.usage().then(u => { usage.textContent = u ? `${formatBytes(u.usage || 0)} usados de ${formatBytes(u.quota || 0)} disponibles` : 'no disponible'; });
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
    h('div', { class: 'help-section' }, 'DATOS'),
    row('Almacenamiento del navegador', usage, h('button', { class: 'btn', onclick: exportZip }, icon('zip'), 'Exportar .zip')),
  );
  modal({ title: 'Ajustes', tag: 'CONFIGURACIÓN', body });
}

function showHelp() {
  const k = (...keys) => h('span', {}, ...keys.flatMap((x, i) => [i ? ' + ' : '', h('kbd', {}, x)]));
  const row = (label, keys) => h('div', {}, h('span', {}, label), keys);
  const body = h('div', {},
    h('div', { class: 'help-section' }, 'ATAJOS DE TECLADO'),
    h('div', { class: 'help-grid' },
      row('Compilar', k('Ctrl', 'S')), row('Compilar (alternativo)', k('Ctrl', 'Enter')),
      row('Negrita', k('Ctrl', 'B')), row('Cursiva / énfasis', k('Ctrl', 'I')),
      row('Comentar líneas', k('Ctrl', '/')), row('Buscar / reemplazar', k('Ctrl', 'F')),
      row('Autocompletar', k('Ctrl', 'Espacio')), row('Expandir fragmento', h('span', {}, h('code', {}, 'fig'), ' + ', h('kbd', {}, 'Tab'))),
      row('Vista código / dividida / PDF', k('Alt', '1·2·3')), row('Mostrar/ocultar panel', k('Ctrl', 'Shift', 'E')),
      row('Zoom del PDF', k('Ctrl', 'rueda')), row('Ayuda', k('F1')),
    ),
    h('div', { class: 'help-section' }, 'FRAGMENTOS (escribí el nombre y presioná Tab)'),
    h('p', { class: 'help-p' }, ...['fig', 'tab', 'eq', 'ali', 'item', 'enum', 'sec', 'sub', 'code', 'plot'].flatMap((s, i) => [i ? ' ' : '', h('code', {}, s)]), ' — figura, tabla, ecuación, ecuaciones alineadas, listas, sección, subsección, código y gráfico pgfplots.'),
    h('div', { class: 'help-section' }, 'CÓMO FUNCIONA'),
    h('p', { class: 'help-p' }, 'Los proyectos se guardan automáticamente en este navegador (IndexedDB). Para respaldarlos o pasarlos a otra computadora usá ', h('b', {}, 'Proyecto → Exportar (.zip)'), '. El .zip también se puede subir a Overleaf o compilar con TeX Live local.'),
    h('p', { class: 'help-p' }, 'Al compilar, los archivos se envían a un servidor TeX Live público y gratuito (', h('b', {}, 'YtoTech'), '; respaldo: ', h('b', {}, 'TeXLive.net'), '). No hay límites de palabras ni de tiempo de la cuenta: solo un límite de frecuencia de algunas solicitudes por segundo.'),
    h('p', { class: 'help-p' }, 'Hacé ', h('b', {}, 'doble clic sobre el texto del PDF'), ' para saltar a esa parte del código. Pegá capturas de pantalla con ', h('kbd', {}, 'Ctrl'), '+', h('kbd', {}, 'V'), ' dentro del editor: se guardan en el proyecto y se inserta la figura.'),
    h('div', { class: 'help-section' }, 'ERRORES FRECUENTES'),
    h('p', { class: 'help-p' }, 'Cada error de la lista muestra el archivo y la línea (clic para ir) y una explicación en castellano. Corregí siempre el ', h('b', {}, 'primer'), ' error: los siguientes suelen ser consecuencia de ese.'),
  );
  modal({ title: 'Ayuda', tag: 'AEROTEX v1.0', body, wide: true });
}

main().catch((err) => {
  console.error(err);
  toast('Error al iniciar AeroTeX: ' + err.message, { type: 'error', timeout: 0 });
});

void escapeHtml; void closeMenu;
