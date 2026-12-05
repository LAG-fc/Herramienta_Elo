// =========================================================================
//  transformer.js — sección «Transformador a LaTeX».
//
//  Pestaña TEXTO: se pega (Ctrl+V) lo copiado de Word, Google Docs, Excel,
//  Hojas de cálculo, LibreOffice o una página web, o se escribe texto plano
//  / Markdown. El resultado LaTeX se ve al instante y se puede copiar,
//  insertar en el cursor del documento o guardar como archivo del proyecto.
//
//  Pestaña IMAGEN DE TABLA: una captura o foto de una tabla se reconoce con
//  OCR (Tesseract, en el navegador) → celdas editables → tabla LaTeX.
//
//  Nada de lo pegado se guarda en el navegador: vive en memoria mientras la
//  página está abierta.
// =========================================================================
/* global ace */
import { h, icon, toast, modal, downloadBlob, debounce, makeDraggable } from './ui.js';
import { convert, renderTable, escapeText, usepackageLines, loadedPackages, packageList, SOURCE_LABELS } from './to-latex.js';

const OPT_DEFAULTS = {
  headingBase: 'section', numberedHeadings: true, tableStyle: 'booktabs', tableFloat: true,
  tableHeader: true, mathNumbered: true, plainOnly: false, splitPct: 50,
};

let host = null;          // funciones que da app.js
let ui = null;            // elementos de la sección
let out = null;           // editor Ace del resultado
let ocrModule = null;     // table-ocr.js (se carga la primera vez que se usa)

const st = {
  open: false,
  tab: 'text',
  opts: { ...OPT_DEFAULTS },
  // Texto
  input: null,            // {html, text, source} lo último pegado con formato
  result: null,           // resultado de convert() (o de la tabla de la imagen)
  // Imagen
  img: null,              // {blob, url, name}
  ocr: null,              // resultado de recognizeTable
  ocrBusy: false,
  ocrRun: 0,
  caption: '',
  headerRows: 1,
};

// ================================================================== API
/** ctx: ver app.js (initTransformer). */
export function initTransformer(ctx) {
  host = ctx;
  const saved = host.getOptions ? host.getOptions() : null;
  if (saved) st.opts = { ...OPT_DEFAULTS, ...saved };
}

export const transformerOpen = () => st.open;

export function openTransformer(tab) {
  if (!ui) build();
  if (tab) setTab(tab);
  st.open = true;
  ui.root.hidden = false;
  document.body.classList.add('tx-open');
  host.onToggle && host.onToggle(true);
  setTheme(host.isDark());
  refreshTargets();
  refreshPackages();
  requestAnimationFrame(() => {
    out.resize();
    if (st.tab === 'text') (st.input && !st.opts.plainOnly ? ui.preview : ui.textarea).focus();
  });
  if (location.hash !== '#transformador') history.replaceState(null, '', '#transformador');
}

export function closeTransformer() {
  if (!st.open) return;
  st.open = false;
  ui.root.hidden = true;
  document.body.classList.remove('tx-open');
  host.onToggle && host.onToggle(false);
  if (location.hash === '#transformador') history.replaceState(null, '', location.pathname + location.search);
  // El motor de OCR ocupa bastante memoria: se libera al salir (se recarga rápido desde la caché)
  if (ocrModule && !st.ocrBusy) ocrModule.terminateOcr();
}

export function setTheme(dark) {
  if (out) out.setTheme(`ace/theme/aerotex_${dark ? 'dark' : 'light'}`);
}

/** El proyecto o el archivo activo cambió: actualizar botones y paquetes. */
export function projectChanged() {
  if (!ui || !st.open) return;
  refreshTargets();
  refreshPackages();
}

// ================================================================== Construcción
function build() {
  const tabBtn = (id, ic, label) => h('button', { 'data-tab': id, role: 'tab', onclick: () => setTab(id) }, icon(ic), h('span', {}, label));
  ui = {};

  // ---------- Cabecera
  ui.tabs = h('div', { class: 'seg tx-tabs', role: 'tablist' }, tabBtn('text', 'words', 'Texto'), tabBtn('image', 'table', 'Imagen de tabla'));
  const head = h('div', { class: 'tx-head' },
    h('div', { class: 'tx-title' }, icon('transform'), h('span', {}, 'TRANSFORMADOR A ', h('b', {}, 'LATEX'))),
    ui.tabs,
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn sm', title: 'Volver al editor (Esc)', onclick: closeTransformer }, icon('x'), h('span', { class: 'tx-hide-sm' }, 'Volver al editor')),
  );

  // ---------- Entrada: texto
  ui.source = h('span', { class: 'tx-chip', hidden: true });
  ui.plainToggle = h('button', { class: 'btn sm', hidden: true, onclick: togglePlain, title: 'Ignorar el formato y convertir solo el texto (o volver al texto con formato)' });
  ui.textarea = h('textarea', {
    class: 'tx-textarea', spellcheck: 'false',
    placeholder: 'Pegá acá (Ctrl+V) lo que copiaste de Word, Google Docs, Excel o una página web.\n\nTambién podés escribir texto o Markdown:\n# Título    ## Subtítulo\n- viñetas    1. listas numeradas\n**negrita**    *cursiva*    $E = mc^2$\n| tabla | con | barras |\n\nUna captura de una tabla se convierte en la pestaña «Imagen de tabla».',
  });
  ui.textarea.addEventListener('input', () => { st.input = null; convertSoon(); });
  ui.textarea.addEventListener('paste', onPaste);
  ui.preview = h('div', { class: 'tx-preview', tabindex: '0', role: 'document', 'aria-label': 'Vista previa de lo pegado' });
  ui.preview.attachShadow({ mode: 'open' });
  ui.previewWrap = h('div', { class: 'tx-preview-wrap', hidden: true }, ui.preview);
  const textIn = h('div', { class: 'tx-col-body' },
    h('div', { class: 'tx-sub' },
      h('span', { class: 'panel-title' }, 'ENTRADA'), ui.source, h('span', { class: 'spacer' }),
      ui.plainToggle,
      h('button', { class: 'btn sm', onclick: pasteFromClipboard, title: 'Pegar lo copiado (también Ctrl+V)' }, icon('copy'), h('span', { class: 'tx-hide-sm' }, 'Pegar')),
      h('button', { class: 'btn sm', onclick: clearText, title: 'Borrar la entrada' }, icon('trash')),
    ),
    h('div', { class: 'tx-input' }, ui.textarea, ui.previewWrap),
    optionsBar('text'),
  );

  // ---------- Entrada: imagen de tabla
  ui.fileInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
  ui.fileInput.addEventListener('change', () => { const f = ui.fileInput.files[0]; ui.fileInput.value = ''; if (f) loadImage(f); });
  ui.imgEl = h('img', { alt: 'Imagen de la tabla' });
  ui.overlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ui.overlay.setAttribute('class', 'tx-overlay-lines');
  ui.overlay.setAttribute('preserveAspectRatio', 'none');
  ui.imgBox = h('div', { class: 'tx-imgbox', hidden: true }, ui.imgEl, ui.overlay);
  ui.dropHint = h('div', { class: 'tx-drop-hint' },
    icon('image', 'big'),
    h('b', {}, 'Pegá (Ctrl+V), soltá o elegí la imagen de una tabla'),
    h('span', {}, 'Una captura de pantalla nítida da el mejor resultado. Se reconoce en tu navegador: la imagen no se envía a ningún servidor.'),
    h('button', { class: 'btn', onclick: () => ui.fileInput.click() }, icon('upload'), 'Elegir imagen…'),
  );
  ui.drop = h('div', { class: 'tx-drop', tabindex: '0' }, ui.dropHint, ui.imgBox);
  ui.drop.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); ui.drop.classList.add('over'); } });
  ui.drop.addEventListener('dragleave', () => ui.drop.classList.remove('over'));
  ui.drop.addEventListener('drop', (e) => {
    ui.drop.classList.remove('over');
    const f = [...(e.dataTransfer?.files || [])].find(x => x.type.startsWith('image/'));
    if (f) { e.preventDefault(); loadImage(f); }
  });
  ui.progress = h('div', { class: 'tx-progress', hidden: true }, h('div', { class: 'bar' }, h('span')), h('div', { class: 'msg' }));
  ui.grid = h('div', { class: 'tx-grid-wrap' });
  ui.gridHead = h('div', { class: 'tx-sub', hidden: true },
    h('span', { class: 'panel-title' }, 'CELDAS RECONOCIDAS'),
    h('span', { class: 'tx-note' }, 'Hacé clic en una celda para corregirla. En ámbar: lectura dudosa.'),
  );
  const imageIn = h('div', { class: 'tx-col-body' },
    h('div', { class: 'tx-sub' },
      h('span', { class: 'panel-title' }, 'IMAGEN'), h('span', { class: 'spacer' }),
      h('button', { class: 'btn sm', onclick: () => ui.fileInput.click() }, icon('upload'), h('span', { class: 'tx-hide-sm' }, 'Elegir…')),
      h('button', { class: 'btn sm', onclick: pasteFromClipboard, title: 'Pegar una imagen copiada (también Ctrl+V)' }, icon('copy'), h('span', { class: 'tx-hide-sm' }, 'Pegar')),
      ui.retryBtn = h('button', { class: 'btn sm', onclick: () => st.img && runOcr(), title: 'Volver a reconocer la imagen', hidden: true }, icon('refresh')),
      h('button', { class: 'btn sm', onclick: clearImage, title: 'Quitar la imagen' }, icon('trash')),
    ),
    ui.drop, ui.progress, ui.gridHead, ui.grid,
    optionsBar('image'),
    ui.fileInput,
  );

  ui.inText = textIn; ui.inImage = imageIn;
  const inCol = h('section', { class: 'tx-col tx-in' }, textIn, imageIn);

  // ---------- Salida
  ui.stats = h('span', { class: 'tx-stats' });
  ui.aceBox = h('div', { class: 'tx-ace' });
  ui.empty = h('div', { class: 'tx-empty' }, icon('file-tex', 'big'), h('p', {}, 'Acá aparece el código LaTeX.'), h('p', { class: 'dim' }, 'Podés editarlo antes de copiarlo o insertarlo.'));
  ui.pk = h('div', { class: 'tx-pk', hidden: true });
  ui.warn = h('div', { class: 'tx-warn', hidden: true });
  ui.btnInsert = h('button', { class: 'btn primary', onclick: insertIntoDocument }, icon('edit'), h('span', {}, 'Insertar en el documento'));
  ui.btnSave = h('button', { class: 'btn', onclick: saveAsFile }, icon('file-plus'), h('span', {}, 'Guardar como archivo…'));
  ui.btnDownload = h('button', { class: 'btn', onclick: downloadTex, title: 'Descargar el código como archivo .tex' }, icon('download'), h('span', { class: 'tx-hide-sm' }, '.tex'));
  ui.target = h('div', { class: 'tx-target' });
  const outCol = h('section', { class: 'tx-col tx-out' },
    h('div', { class: 'tx-sub' },
      h('span', { class: 'panel-title' }, 'LATEX'), ui.stats, h('span', { class: 'spacer' }),
      h('button', { class: 'btn sm', onclick: copyLatex, title: 'Copiar el código LaTeX' }, icon('copy'), h('span', {}, 'Copiar')),
    ),
    h('div', { class: 'tx-ace-wrap' }, ui.aceBox, ui.empty),
    ui.pk, ui.warn,
    h('div', { class: 'tx-actions' }, ui.target, h('div', { class: 'tx-btns' }, ui.btnInsert, ui.btnSave, ui.btnDownload)),
  );

  ui.gutter = h('div', { class: 'tx-gutter', title: 'Arrastrar para redimensionar' });
  ui.body = h('div', { class: 'tx-body' }, inCol, ui.gutter, outCol);
  ui.root = h('div', { id: 'transformer', class: 'tx', hidden: true, role: 'region', 'aria-label': 'Transformador a LaTeX' }, head, ui.body);
  document.body.append(ui.root);
  applySplit();
  makeDraggable(ui.gutter, {
    axis: 'x',
    onStart: () => ({ w: ui.body.getBoundingClientRect().width, pct: st.opts.splitPct }),
    onMove: (dx, e, c) => { st.opts.splitPct = Math.min(75, Math.max(25, c.pct + (dx / c.w) * 100)); applySplit(); out.resize(); },
    onEnd: () => saveOpts(),
  });

  // ---------- Editor del resultado
  out = ace.edit(ui.aceBox, {
    mode: 'ace/mode/latex', theme: 'ace/theme/aerotex_dark', fontSize: 13,
    fontFamily: 'JetBrains Mono, ui-monospace, monospace', showPrintMargin: false, wrap: true,
    indentedSoftWrap: false, tabSize: 2, useSoftTabs: true, highlightActiveLine: false,
    displayIndentGuides: true, animatedScroll: false, fixedWidthGutter: true,
    enableBasicAutocompletion: false, enableLiveAutocompletion: false, enableSnippets: false,
  });
  out.renderer.setPadding(10);
  out.renderer.setScrollMargin(8, 8, 0, 0);
  out.on('change', () => { ui.empty.hidden = !!out.getValue(); });

  // ---------- Teclado y pegado en cualquier parte de la sección
  ui.root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.querySelector('.modal-backdrop, .menu') && !e.target.closest('.ace_search')) { e.preventDefault(); closeTransformer(); }
  });
  document.addEventListener('paste', (e) => {
    if (!st.open || document.querySelector('.modal-backdrop')) return;
    const t = e.target;
    if (t.closest && (t.closest('.tx-ace') || t.closest('.tx-grid') || t.closest('.tx-opts') || t === ui.textarea)) return;
    onPaste(e);
  });
  setTab(st.tab);
  setOutput('');
}

/** Barra de opciones (cada pestaña muestra las que le corresponden). */
function optionsBar(kind) {
  const sel = (key, opts, title) => {
    const s = h('select', { title }, ...opts.map(([v, l]) => h('option', { value: v }, l)));
    s.value = String(st.opts[key]);
    s.addEventListener('change', () => { st.opts[key] = s.value; optionChanged(); });
    s.dataset.opt = key;
    return s;
  };
  const chk = (key, label, title) => {
    const c = h('input', { type: 'checkbox' });
    c.checked = !!st.opts[key];
    c.dataset.opt = key;
    c.addEventListener('change', () => { st.opts[key] = c.checked; optionChanged(); });
    return h('label', { class: 'tx-check', title }, c, h('span', {}, label));
  };
  const field = (label, control) => h('label', { class: 'tx-field' }, h('span', {}, label), control);
  const tableStyle = field('Tablas', sel('tableStyle', [['booktabs', 'Profesional (booktabs)'], ['grid', 'Con todos los bordes']], 'Estilo de las tablas'));
  const float = chk('tableFloat', 'Con título y etiqueta', 'Tabla flotante: table[H] con \\caption y \\label (aparece en el índice de tablas y se puede citar con \\cref)');
  if (kind === 'text') {
    return h('div', { class: 'tx-opts' },
      field('Título más alto', sel('headingBase', [['chapter', '\\chapter'], ['section', '\\section'], ['subsection', '\\subsection'], ['subsubsection', '\\subsubsection']], 'Comando que recibe el título de mayor nivel del texto pegado')),
      chk('numberedHeadings', 'Títulos numerados', 'Desmarcado: \\section* (sin número)'),
      tableStyle, float,
      chk('tableHeader', '1.ª fila = encabezado', 'La primera fila de cada tabla se trata como encabezado (con línea debajo)'),
      chk('mathNumbered', 'Ecuaciones numeradas', 'equation (numerada) o equation* (sin número)'),
    );
  }
  ui.headerSel = h('select', { title: 'Cantidad de filas de encabezado' }, ...[0, 1, 2, 3].map(n => h('option', { value: n }, String(n))));
  ui.headerSel.addEventListener('change', () => { st.headerRows = +ui.headerSel.value; renderGrid(); imageLatex(); });
  ui.captionInput = h('input', { type: 'text', placeholder: 'Título de la tabla', spellcheck: 'true' });
  ui.captionInput.addEventListener('input', debounce(() => { st.caption = ui.captionInput.value; imageLatex(); }, 250));
  return h('div', { class: 'tx-opts' },
    field('Encabezado', ui.headerSel),
    tableStyle, float,
    h('label', { class: 'tx-field grow' }, h('span', {}, 'Título'), ui.captionInput),
  );
}

function syncOptionControls() {
  for (const el of ui.root.querySelectorAll('[data-opt]')) {
    if (el.type === 'checkbox') el.checked = !!st.opts[el.dataset.opt]; else el.value = String(st.opts[el.dataset.opt]);
  }
}

function optionChanged() {
  syncOptionControls();
  saveOpts();
  if (st.tab === 'text') runConvert(); else imageLatex();
}

function saveOpts() { if (host.setOptions) host.setOptions({ ...st.opts }); }

function applySplit() {
  ui.body.style.setProperty('--tx-split', st.opts.splitPct + '%');
}

function setTab(tab) {
  st.tab = tab;
  for (const b of ui.tabs.children) { b.classList.toggle('active', b.dataset.tab === tab); b.setAttribute('aria-selected', b.dataset.tab === tab); }
  ui.inText.hidden = tab !== 'text';
  ui.inImage.hidden = tab !== 'image';
  if (tab === 'text') runConvert(); else imageLatex();
  requestAnimationFrame(() => { if (tab === 'image' && !st.img) ui.drop.focus(); });
}

// ================================================================== Pegado
async function onPaste(e) {
  const cd = e.clipboardData;
  if (!cd) return;
  const files = [...cd.items || []].filter(it => it.kind === 'file' && it.type.startsWith('image/')).map(it => it.getAsFile()).filter(Boolean);
  const html = cd.getData('text/html');
  const text = cd.getData('text/plain');
  // Una imagen sola (captura de pantalla) → reconocimiento de tabla
  if (files.length && !text.trim() && (!html || !/<(p|table|li|h\d)[\s>]/i.test(html))) {
    e.preventDefault();
    setTab('image');
    loadImage(files[0]);
    return;
  }
  if (st.tab === 'image') {
    // Una tabla copiada de una página o de Excel también sirve en esta pestaña
    if (html && /<table[\s>]/i.test(html)) { e.preventDefault(); setTab('text'); acceptPaste(html, text); }
    else if (text.trim()) toast('En esta pestaña se pega una imagen. Para texto usá la pestaña «Texto».', { type: 'info' });
    return;
  }
  e.preventDefault();
  acceptPaste(html, text);
}

function acceptPaste(html, text) {
  if (html && html.trim()) {
    st.input = { html, text, source: null };
    st.opts.plainOnly = false;
    showRich();
    runConvert();
  } else if (text) {
    st.input = null;
    // Se reemplaza la selección (o se agrega en el cursor) como un pegado común
    const ta = ui.textarea;
    showPlain();
    const a = ta.selectionStart ?? ta.value.length, b = ta.selectionEnd ?? ta.value.length;
    ta.setRangeText(text, a, b, 'end');
    runConvert();
    ta.focus();
  }
}

async function pasteFromClipboard() {
  if (!navigator.clipboard) { toast('Tu navegador no permite leer el portapapeles con un botón: usá Ctrl+V.', { type: 'info' }); return; }
  try {
    if (navigator.clipboard.read) {
      const items = await navigator.clipboard.read();
      let html = '', text = '', img = null;
      for (const it of items) {
        if (it.types.includes('text/html') && !html) html = await (await it.getType('text/html')).text();
        if (it.types.includes('text/plain') && !text) text = await (await it.getType('text/plain')).text();
        const it2 = it.types.find(t => t.startsWith('image/'));
        if (it2 && !img) img = await it.getType(it2);
      }
      if (img && !text.trim()) { setTab('image'); loadImage(new File([img], 'imagen.' + (img.type.split('/')[1] || 'png'), { type: img.type })); return; }
      if (st.tab === 'image' && !(html && /<table[\s>]/i.test(html))) { toast('El portapapeles no tiene una imagen.', { type: 'info' }); return; }
      if (st.tab === 'image') setTab('text');
      if (html || text) { if (!html) { ui.textarea.value = ''; } acceptPaste(html, text); return; }
      toast('El portapapeles está vacío.', { type: 'info' });
    } else {
      const text = await navigator.clipboard.readText();
      if (st.tab === 'image') { toast('Para pegar una imagen usá Ctrl+V.', { type: 'info' }); return; }
      ui.textarea.value = '';
      acceptPaste('', text);
    }
  } catch (err) {
    toast('El navegador no dio permiso para leer el portapapeles. Usá Ctrl+V (en el celular: mantené apretado y «Pegar»).', { type: 'info', timeout: 6000 });
  }
}

/**
 * Vista previa de lo pegado, aislada en un shadow root (los estilos de Word no afectan a AeroTeX).
 * Se quitan scripts, manejadores de eventos, enlaces y direcciones peligrosas: el portapapeles
 * puede traer HTML armado por una página web.
 */
function renderPreview(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, iframe, frame, frameset, object, embed, applet, link, meta, base, form, input, button, textarea, select, noscript, template, portal, animate, set, animatemotion, animatetransform').forEach(n => n.remove());
  for (const el of doc.querySelectorAll('*')) {
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase();
      if (n.startsWith('on') || n === 'href' || n === 'xlink:href' || n === 'action' || n === 'formaction' || n === 'srcdoc') el.removeAttribute(a.name);
      else if ((n === 'src' || n === 'srcset' || n === 'background' || n === 'poster') && !/^\s*(https?:|data:image\/(png|jpe?g|gif|webp|bmp);)/i.test(a.value)) el.removeAttribute(a.name);
    }
  }
  const css = [...doc.querySelectorAll('style')].map(x => x.textContent.replace(/@import[^;]*;/gi, '')).join('\n');
  doc.querySelectorAll('style').forEach(x => x.remove());
  const root = ui.preview.shadowRoot;
  const base = document.createElement('style');
  base.textContent = ':host{all:initial;display:block}.page{padding:14px 16px;font:14px/1.45 Calibri,Arial,sans-serif;color:#111;background:#fff;overflow-wrap:break-word}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:2px 6px;vertical-align:top}img{max-width:100%;height:auto}\n' + css;
  const page = document.createElement('div');
  page.className = 'page';
  for (const n of [...doc.body.childNodes]) page.append(document.importNode(n, true));
  root.replaceChildren(base, page);
}

function showRich() {
  renderPreview(st.input.html);
  ui.textarea.hidden = true;
  ui.previewWrap.hidden = false;
  ui.preview.hidden = false;
  ui.plainToggle.hidden = false;
  ui.plainToggle.replaceChildren(icon('words'), h('span', { class: 'tx-hide-sm' }, 'Solo texto'));
  ui.preview.focus();
  ui.preview.scrollTop = 0;
}

function showPlain() {
  ui.textarea.hidden = false;
  ui.previewWrap.hidden = true;
  ui.preview.hidden = true;
  ui.preview.shadowRoot.replaceChildren();
  ui.plainToggle.hidden = !st.input;
  if (st.input) ui.plainToggle.replaceChildren(icon('bold'), h('span', { class: 'tx-hide-sm' }, 'Con formato'));
}

/** Alterna entre usar el formato pegado y usar solo el texto. */
function togglePlain() {
  if (!st.input) return;
  st.opts.plainOnly = !st.opts.plainOnly;
  if (st.opts.plainOnly) { ui.textarea.value = st.input.text || ''; showPlain(); }
  else showRich();
  runConvert();
}

function clearText() {
  st.input = null;
  st.opts.plainOnly = false;
  ui.textarea.value = '';
  showPlain();
  runConvert();
  ui.textarea.focus();
}

// ================================================================== Conversión de texto
const convertSoon = debounce(() => runConvert(), 250);

function runConvert() {
  if (st.tab !== 'text' || !ui) return;
  const o = { ...st.opts };
  let res = null;
  try {
    if (st.input && !st.opts.plainOnly) res = convert({ html: st.input.html, text: st.input.text }, o);
    else if (ui.textarea.value.trim()) res = convert({ text: ui.textarea.value }, o);
  } catch (err) {
    console.error(err);
    toast('No se pudo convertir lo pegado: ' + err.message, { type: 'error' });
  }
  st.result = res;
  const src = st.input && !st.opts.plainOnly ? res?.source : (ui.textarea.value.trim() ? 'text' : null);
  ui.source.hidden = !src;
  if (src) ui.source.textContent = SOURCE_LABELS[src] || src;
  setOutput(res ? res.latex : '');
  renderStats(res ? res.stats : null);
  const warnings = res ? [...res.warnings] : [];
  const noCap = res ? (res.latex.match(/\\caption\{Descripción de la tabla\.\}/g) || []).length : 0;
  if (noCap) warnings.push(noCap === 1 ? 'La tabla no tiene título: reemplazá «Descripción de la tabla.» en \\caption{…}.' : `${noCap} tablas no tienen título: reemplazá «Descripción de la tabla.» en cada \\caption{…}.`);
  renderWarnings(warnings);
  refreshPackages();
}

function renderStats(stats) {
  ui.stats.replaceChildren();
  if (!stats) return;
  const names = { headings: ['título', 'títulos'], paragraphs: ['párrafo', 'párrafos'], lists: ['lista', 'listas'], tables: ['tabla', 'tablas'], equations: ['ecuación', 'ecuaciones'], images: ['imagen', 'imágenes'], footnotes: ['nota', 'notas'], links: ['enlace', 'enlaces'] };
  for (const [k, [one, many]] of Object.entries(names)) {
    const n = stats[k];
    if (n) ui.stats.append(h('span', { class: 'tx-chip dim' }, `${n} ${n === 1 ? one : many}`));
  }
}

function renderWarnings(list) {
  ui.warn.replaceChildren(...list.map(w => h('div', { class: 'item' }, icon('alert'), h('span', {}, w))));
  ui.warn.hidden = !list.length;
}

function setOutput(text) {
  if (!out) return;
  if (out.getValue() !== text) {
    out.session.doc.setValue(text); // con «deshacer»: Ctrl+Z recupera lo editado a mano
    out.clearSelection();
    out.scrollToLine(0, false, false, () => {});
  }
  ui.empty.hidden = !!text;
  refreshTargets();
}

// ================================================================== Paquetes
function currentPackages() {
  return st.result?.packages || [];
}

function missingPackages() {
  if (!host.hasProject()) return [];
  const loaded = loadedPackages(host.projectTexts());
  return currentPackages().filter(p => !loaded.has(p.name));
}

function refreshPackages() {
  if (!ui) return;
  const pk = currentPackages();
  ui.pk.hidden = !pk.length || !out.getValue().trim();
  if (ui.pk.hidden) return;
  const proj = host.hasProject();
  const loaded = proj ? loadedPackages(host.projectTexts()) : new Set();
  const missing = pk.filter(p => !loaded.has(p.name));
  const chips = pk.map(p => h('span', { class: 'tx-chip ' + (!proj ? '' : loaded.has(p.name) ? 'ok' : 'miss'), title: !proj ? '' : loaded.has(p.name) ? 'Ya está en el preámbulo del proyecto' : 'Falta en el preámbulo del proyecto' },
    proj ? icon(loaded.has(p.name) ? 'check' : 'alert') : null, p.options ? `${p.name} [${p.options}]` : p.name));
  const lines = usepackageLines(pk);
  let note;
  if (!proj) note = h('span', { class: 'tx-note' }, 'Necesita en el preámbulo:');
  else if (missing.length) note = h('span', { class: 'tx-note warn' }, `Falta${missing.length > 1 ? 'n' : ''} en tu proyecto (se agrega${missing.length > 1 ? 'n' : ''} al insertar):`);
  else note = h('span', { class: 'tx-note ok' }, 'Tu proyecto ya carga los paquetes necesarios:');
  ui.pk.replaceChildren(
    h('div', { class: 'row' }, note, ...chips, h('span', { class: 'spacer' }),
      h('button', { class: 'btn sm', title: 'Copiar las líneas \\usepackage', onclick: () => copyText(lines.join('\n'), 'Líneas \\usepackage copiadas.') }, icon('copy'), h('span', { class: 'tx-hide-sm' }, '\\usepackage'))),
  );
}

// ================================================================== Acciones
function refreshTargets() {
  if (!ui) return;
  const has = !!out.getValue().trim();
  const proj = host.hasProject();
  const active = proj ? host.activeFile() : null;
  ui.btnInsert.disabled = !has || !active;
  ui.btnSave.disabled = !has || !proj;
  ui.btnDownload.disabled = !has;
  ui.target.replaceChildren(
    !proj ? h('span', {}, icon('info'), 'Sin proyecto abierto: copiá el código o descargalo como .tex.')
      : active ? h('span', {}, icon('file-tex'), 'Se inserta en ', h('b', {}, active), ', donde está el cursor.')
        : h('span', {}, icon('info'), 'Abrí un archivo .tex en el editor para insertar ahí, o guardalo como archivo nuevo.'),
  );
  ui.btnInsert.title = active ? `Insertar en ${active}, donde está el cursor` : 'Abrí un archivo .tex en el editor para poder insertar';
}

async function copyText(text, msg) {
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    const ta = h('textarea', { style: { position: 'fixed', opacity: '0', top: '0' } });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (!ok) { toast('No se pudo copiar: seleccioná el código y usá Ctrl+C.', { type: 'warn' }); return; }
  }
  toast(msg, { type: 'ok', timeout: 2200 });
}

function copyLatex() {
  const text = out.getValue();
  if (!text.trim()) { toast('Todavía no hay código para copiar.', { type: 'info' }); return; }
  copyText(text, 'Código LaTeX copiado.');
}

function downloadTex() {
  const body = out.getValue();
  if (!body.trim()) return;
  const lines = usepackageLines(currentPackages());
  const head = lines.length ? `% Paquetes necesarios en el preámbulo:\n${lines.map(l => '%   ' + l).join('\n')}\n\n` : '';
  downloadBlob(new Blob([head + body + '\n'], { type: 'text/x-tex' }), 'transformado.tex');
}

/** Imágenes que venían dentro de lo pegado: se agregan al proyecto (y se ajusta la ruta si ya existía). */
async function addImages(text) {
  const imgs = (st.tab === 'text' ? st.result?.images : null) || [];
  const added = [];
  for (const im of imgs) {
    if (!text.includes(`{${im.path}}`)) continue;
    let blob = im.blob;
    if (im.needsConvert) { try { blob = await toPng(blob); } catch (e) { continue; } }
    const path = host.addBinaryFile(im.path, blob);
    if (path !== im.path) text = text.split(`{${im.path}}`).join(`{${path}}`);
    added.push(path);
  }
  return { text, added };
}

async function toPng(blob) {
  const bmp = await createImageBitmap(blob).catch(async () => {
    const img = new Image();
    img.src = URL.createObjectURL(blob);
    await img.decode();
    return img;
  });
  const c = document.createElement('canvas');
  c.width = bmp.width || 800; c.height = bmp.height || 600;
  const cx = c.getContext('2d');
  cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height);
  cx.drawImage(bmp, 0, 0);
  return new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('PNG')), 'image/png'));
}

/** Agrega al preámbulo los paquetes que falten. Devuelve los nombres agregados. */
function addMissingPackages() {
  const missing = missingPackages();
  if (!missing.length) return [];
  const path = host.addPreamble(usepackageLines(missing));
  return path ? missing.map(p => p.name) : [];
}

async function insertIntoDocument() {
  let text = out.getValue().trim();
  if (!text) return;
  if (!host.activeFile()) { refreshTargets(); return; }
  const imgs = await addImages(text);
  text = imgs.text;
  const where = await host.insertText(text + '\n');
  if (!where) return;
  const pkgs = addMissingPackages();
  const parts = [`Se insertó en ${where.path} (línea ${where.line}).`];
  if (pkgs.length) parts.push(`Paquetes agregados al preámbulo: ${pkgs.join(', ')}.`);
  if (imgs.added.length) parts.push(`Imágenes agregadas: ${imgs.added.join(', ')}.`);
  closeTransformer();
  toast(parts.join(' '), { type: 'ok', timeout: 7000 });
}

async function saveAsFile() {
  let text = out.getValue().trim();
  if (!text || !host.hasProject()) return;
  const active = host.activeFile();
  const def = host.uniquePath(host.hasDir('secciones') ? 'secciones/transformado.tex' : 'transformado.tex');
  const input = h('input', { type: 'text', value: def, spellcheck: 'false', autocomplete: 'off' });
  const chk = h('input', { type: 'checkbox', checked: !!active, disabled: !active, style: { width: '16px', height: '16px', accentColor: 'var(--accent)' } });
  const err = h('div', { class: 'help', style: { color: 'var(--err)' } });
  const body = h('div', {},
    h('div', { class: 'field' }, h('label', {}, 'Nombre del archivo'), input, h('div', { class: 'help' }, 'Podés incluir carpetas, por ejemplo secciones/03-desarrollo-b.tex.'), err),
    h('label', { class: 'tx-check', style: { marginTop: '4px' } }, chk, h('span', {}, active ? `Incluirlo con \\input{…} donde está el cursor en ${active}` : 'Para incluirlo en el documento, abrí un .tex y escribí \\input{…}')),
  );
  const path = await modal({
    title: 'Guardar como archivo', tag: 'TRANSFORMADOR', body,
    actions: [
      { label: 'Cancelar', value: null },
      {
        label: 'Guardar', primary: true,
        validate: () => {
          let v = host.normalizePath(input.value.trim());
          if (v && !/\.tex$/i.test(v)) v += '.tex';
          const msg = !v ? 'Nombre inválido.' : host.fileExists(v) ? 'Ya existe un archivo con ese nombre.' : '';
          err.textContent = msg;
          return !msg;
        },
        getValue: () => { let v = host.normalizePath(input.value.trim()); if (!/\.tex$/i.test(v)) v += '.tex'; return v; },
      },
    ],
  });
  if (!path) return;
  const imgs = await addImages(text);
  text = imgs.text;
  let where = null;
  if (chk.checked && active) where = await host.insertText(`\\input{${path.replace(/\.tex$/i, '')}}\n`);
  host.addTextFile(path, `% ${path} — generado con el Transformador a LaTeX\n\n${text}\n`);
  const pkgs = addMissingPackages();
  const parts = [`Se creó ${path}.`];
  if (where) parts.push(`Se agregó \\input en ${where.path} (línea ${where.line}).`);
  else parts.push(`Para incluirlo en el documento: \\input{${path.replace(/\.tex$/i, '')}}.`);
  if (pkgs.length) parts.push(`Paquetes agregados al preámbulo: ${pkgs.join(', ')}.`);
  closeTransformer();
  toast(parts.join(' '), { type: 'ok', timeout: 8000 });
}

// ================================================================== Imagen de tabla
function loadImage(file) {
  if (!file.type.startsWith('image/')) { toast('Ese archivo no es una imagen.', { type: 'warn' }); return; }
  if (st.img) URL.revokeObjectURL(st.img.url);
  st.img = { blob: file, url: URL.createObjectURL(file), name: file.name || 'imagen' };
  ui.imgEl.src = st.img.url;
  ui.imgBox.hidden = false;
  ui.dropHint.hidden = true;
  ui.drop.classList.add('has-img');
  ui.retryBtn.hidden = false;
  ui.overlay.replaceChildren();
  runOcr();
}

function clearImage() {
  st.ocrRun++;
  if (st.img) URL.revokeObjectURL(st.img.url);
  st.img = null; st.ocr = null; st.caption = '';
  ui.imgEl.removeAttribute('src');
  ui.imgBox.hidden = true;
  ui.dropHint.hidden = false;
  ui.drop.classList.remove('has-img');
  ui.retryBtn.hidden = true;
  ui.progress.hidden = true;
  ui.captionInput.value = '';
  renderGrid();
  imageLatex();
}

const STAGES = {
  load: 'Leyendo la imagen…',
  lines: 'Buscando las líneas de la tabla…',
  engine: 'Cargando el reconocedor de texto (la primera vez descarga unos 6 MB)…',
  ocr: 'Reconociendo el texto…',
  refine: 'Revisando las celdas dudosas…',
  build: 'Armando la tabla…',
};

function setProgress(stage, p) {
  ui.progress.hidden = false;
  ui.progress.classList.toggle('indet', p == null);
  ui.progress.querySelector('.bar span').style.width = p == null ? '' : Math.round(p * 100) + '%';
  ui.progress.querySelector('.msg').textContent = (STAGES[stage] || stage) + (p != null && (stage === 'ocr' || stage === 'engine' || stage === 'refine') ? ` ${Math.round(p * 100)} %` : '');
}

async function runOcr() {
  const run = ++st.ocrRun;
  st.ocrBusy = true;
  st.ocr = null;
  renderGrid();
  imageLatex();
  setProgress('load', null);
  try {
    if (!ocrModule) ocrModule = await import('./table-ocr.js');
    const res = await ocrModule.recognizeTable(st.img.blob, {
      onProgress: ({ stage, progress }) => { if (run === st.ocrRun) setProgress(stage, ['ocr', 'engine', 'refine'].includes(stage) ? progress : null); },
    });
    if (run !== st.ocrRun) return;
    st.ocr = res;
    st.headerRows = res.headerRows;
    ui.headerSel.value = String(Math.min(3, res.headerRows));
    st.caption = res.caption || '';
    ui.captionInput.value = st.caption;
    ui.progress.hidden = true;
    drawOverlay(res.overlay);
    renderGrid();
    imageLatex();
    if (!res.rows.length) toast('No se encontró texto en la imagen. Probá con una captura más grande o más nítida.', { type: 'warn', timeout: 6000 });
    else {
      const low = res.rows.reduce((n, r) => n + r.cells.filter(c => c.text && c.conf < 75).length, 0);
      if (low) toast(`Revisá las ${low} celda${low > 1 ? 's' : ''} marcada${low > 1 ? 's' : ''} en ámbar: el reconocimiento no está seguro.`, { type: 'info', timeout: 5000 });
    }
  } catch (err) {
    if (run !== st.ocrRun) return;
    console.error(err);
    ui.progress.hidden = true;
    toast('No se pudo reconocer la imagen: ' + err.message, { type: 'error', timeout: 8000 });
  } finally {
    if (run === st.ocrRun) st.ocrBusy = false;
    if (!st.open && ocrModule && !st.ocrBusy) ocrModule.terminateOcr();
  }
}

function drawOverlay(ov) {
  ui.overlay.replaceChildren();
  if (!ov || (!ov.xs.length && !ov.ys.length)) return;
  ui.overlay.setAttribute('viewBox', `0 0 ${ov.w} ${ov.h}`);
  const NS = 'http://www.w3.org/2000/svg';
  const y0 = ov.ys.length ? ov.ys[0] : 0, y1 = ov.ys.length ? ov.ys[ov.ys.length - 1] : ov.h;
  const x0 = ov.xs.length ? ov.xs[0] : 0, x1 = ov.xs.length ? ov.xs[ov.xs.length - 1] : ov.w;
  const line = (a, b, c, d) => { const l = document.createElementNS(NS, 'line'); l.setAttribute('x1', a); l.setAttribute('y1', b); l.setAttribute('x2', c); l.setAttribute('y2', d); l.setAttribute('vector-effect', 'non-scaling-stroke'); ui.overlay.append(l); };
  for (const x of ov.xs) line(x, y0, x, y1);
  for (const y of ov.ys) line(x0, y, x1, y);
}

/** Grilla editable con lo reconocido (celdas combinadas incluidas). */
function renderGrid() {
  const rows = st.ocr?.rows || [];
  ui.gridHead.hidden = !rows.length;
  ui.grid.replaceChildren();
  if (!rows.length) return;
  let plaintext = true;
  const table = h('table', { class: 'tx-grid' });
  rows.forEach((r, ri) => {
    const tr = h('tr', { class: ri < st.headerRows ? 'hdr' : '' });
    for (const cell of r.cells) {
      const td = h('td', { colspan: cell.colspan > 1 ? cell.colspan : null, rowspan: cell.rowspan > 1 ? cell.rowspan : null, class: cell.text && cell.conf < 75 ? 'low' : '', spellcheck: 'false' });
      try { td.contentEditable = plaintext ? 'plaintext-only' : 'true'; } catch (e) { plaintext = false; td.contentEditable = 'true'; }
      if (td.contentEditable !== 'plaintext-only') { plaintext = false; td.contentEditable = 'true'; }
      td.textContent = cell.text;
      td.addEventListener('input', () => { cell.text = td.innerText.replace(/\s*\n\s*/g, ' ').trim(); td.classList.remove('low'); cell.conf = 100; imageLatexSoon(); });
      td.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); moveCell(td, e.shiftKey ? -1 : 1); } });
      td.addEventListener('paste', (e) => { e.preventDefault(); e.stopPropagation(); const t = (e.clipboardData?.getData('text/plain') || '').replace(/\s+/g, ' '); document.execCommand('insertText', false, t); });
      tr.append(td);
    }
    table.append(tr);
  });
  ui.grid.append(table);
}

function moveCell(td, dir) {
  const all = [...ui.grid.querySelectorAll('td')];
  const next = all[all.indexOf(td) + dir];
  if (next) { next.focus(); const r = document.createRange(); r.selectNodeContents(next); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
}

const imageLatexSoon = debounce(() => imageLatex(), 200);

function imageLatex() {
  if (st.tab !== 'image' || !ui) return;
  const rows = st.ocr?.rows || [];
  if (!rows.length) {
    st.result = null;
    setOutput('');
    renderStats(null);
    renderWarnings([]);
    refreshPackages();
    return;
  }
  const pk = new Map();
  const model = {
    rows: rows.map(r => ({ cells: r.cells.map(c => ({ latex: escapeText(c.text, { keepLatex: true, pk }), colspan: c.colspan, rowspan: c.rowspan, align: c.align })) })),
    headerRows: st.headerRows,
    caption: st.caption ? escapeText(st.caption, { pk }) : '',
  };
  const latex = renderTable(model, { ...st.opts, tableHeader: st.headerRows > 0 }, pk);
  const warnings = [];
  if (st.opts.tableFloat && !st.caption) warnings.push('Escribí el título de la tabla (campo «Título»): reemplaza a «Descripción de la tabla.».');
  st.result = { latex, packages: packageList(pk), warnings, images: [], stats: { tables: 1 } };
  setOutput(latex);
  renderStats(null);
  ui.stats.append(h('span', { class: 'tx-chip dim' }, `${rows.length} fila${rows.length > 1 ? 's' : ''}`), h('span', { class: 'tx-chip dim' }, st.ocr.mode === 'grid' ? 'con grilla' : 'sin grilla'));
  renderWarnings(warnings);
  refreshPackages();
}
