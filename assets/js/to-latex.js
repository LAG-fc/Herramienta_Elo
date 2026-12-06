// =========================================================================
//  to-latex.js — Transformador a LaTeX: texto con formato → código LaTeX.
//
//  Entrada: el HTML que Word, Google Docs, Excel, Hojas de cálculo,
//  LibreOffice o una página web dejan en el portapapeles (o texto plano,
//  con o sin Markdown). Se conserva la estructura:
//    títulos → \section…   negrita/cursiva/subrayado/tachado/índices
//    listas (también las de Word, que no son listas HTML) → itemize/enumerate
//    tablas con celdas combinadas → tabular / tabularx + booktabs + multirow
//    ecuaciones de Word (OMML) y MathML → equation / $…$
//    notas al pie → \footnote   enlaces → \href   imágenes → figure
//  Se escapan los caracteres especiales de LaTeX y los Unicode que pdfLaTeX
//  no imprime (≤, α, →…).
// =========================================================================
import { textChar, fromSymbolFont, ommlCommentToLatex, mathmlToLatex, parseMathmlString, needsAmssymb } from './math-convert.js';

export const DEFAULT_OPTIONS = {
  headingBase: 'section',   // nivel del título más alto: chapter | section | subsection
  numberedHeadings: true,
  stripHeadingNumbers: true,
  tableStyle: 'booktabs',   // booktabs | grid
  tableFloat: true,         // table[H] con \caption y \label
  tableHeader: true,        // la primera fila es encabezado
  mathNumbered: true,       // equation (numerada) o equation*
  keepLatex: true,          // respetar $…$ ya escrito
  figureDir: 'figuras',
};

const LEVELS = ['part', 'chapter', 'section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph'];
const SKIP_TAGS = new Set(['script', 'style', 'meta', 'link', 'title', 'head', 'template', 'noscript', 'iframe', 'object', 'embed', 'button', 'input', 'select', 'textarea', 'svg', 'canvas', 'video', 'audio', 'xml', 'o:smarttagtype', 'colgroup', 'col']);
const BLOCK_TAGS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'table', 'blockquote', 'pre', 'hr', 'section', 'article', 'header', 'footer', 'figure', 'figcaption', 'dl', 'dt', 'dd', 'address', 'center', 'main', 'nav', 'aside', 'body', 'html', 'tbody', 'thead', 'tfoot', 'tr', 'td', 'th', 'caption', 'details', 'summary', 'form', 'fieldset', 'google-sheets-html-origin']);
const TABLE_CAPTION = /^\s*(tabla|table|cuadro)\s*(n[º°o.]*\s*)?\d+(\.\d+)?\s*[.:\-–—]?\s*/i;
const FIGURE_CAPTION = /^\s*(figura|fig\.?|figure|imagen|gr[aá]fico|ilustraci[oó]n)\s*(n[º°o.]*\s*)?\d+(\.\d+)?\s*[.:\-–—]?\s*/i;
const URL_RE = /\bhttps?:\/\/[^\s<>"'`]+[^\s<>"'`.,;:!?)\]}]/g;

// ================================================================== Utilidades
export function slug(s, max = 32) {
  const out = String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  // Hasta 5 palabras y `max` caracteres, sin cortar una palabra al medio
  let res = '';
  for (const w of out.split('-').slice(0, 5)) {
    if (!w) continue;
    const next = res ? res + '-' + w : w;
    if (next.length > max) { if (!res) res = w.slice(0, max); break; }
    res = next;
  }
  return res;
}

/** Texto visible aproximado de un fragmento LaTeX (para medir columnas). */
export function plainOf(latex) {
  return String(latex)
    .replace(/\\(textbf|emph|textit|underline|sout|textsc|texttt|textsuperscript|textsubscript|mathrm|text)\{/g, '{')
    .replace(/\\multi(column|row)\{[^}]*\}\{[^}]*\}/g, '')
    .replace(/\$[^$]*\$/g, 'x')
    .replace(/\\[a-zA-Z]+\*?(\[[^\]]*\])?/g, '')
    .replace(/\\./g, 'x')
    .replace(/[{}~]/g, '')
    .trim();
}

function parseStyle(s) {
  const out = {};
  if (!s) return out;
  for (const decl of String(s).split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const k = decl.slice(0, i).trim().toLowerCase();
    if (k) out[k] = decl.slice(i + 1).trim().replace(/\s*!important$/i, '');
  }
  return out;
}

const use = (pk, name, opt = '') => { if (!pk.has(name) || (opt && !pk.get(name))) pk.set(name, opt); };

function escUrl(u) {
  return String(u).replace(/\\/g, '/').replace(/([%#])/g, '\\$1').replace(/[{}]/g, '').replace(/\s/g, '%20');
}

/** Escapa texto común para LaTeX. ctx: {keepLatex, code, pk} */
export function escapeText(s, ctx = {}) {
  const pk = ctx.pk || new Map();
  if (!s) return '';
  // Fórmulas ya escritas en LaTeX ($…$, \(…\), \[…\]) y direcciones web
  if (ctx.keepLatex && !ctx.code) {
    const re = /(\$\$[^$]+\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?=[^\s$])(?:[^$\\\n]|\\.)+?(?<=\S)\$(?!\d))/g;
    if (re.test(s)) {
      re.lastIndex = 0;
      let out = '', last = 0, m;
      while ((m = re.exec(s))) {
        out += escapeText(s.slice(last, m.index), { ...ctx, keepLatex: false });
        out += m[0];
        use(pk, 'amsmath');
        last = m.index + m[0].length;
      }
      return out + escapeText(s.slice(last), { ...ctx, keepLatex: false });
    }
  }
  if (!ctx.code && !ctx.noUrl) {
    URL_RE.lastIndex = 0;
    if (URL_RE.test(s)) {
      URL_RE.lastIndex = 0;
      let out = '', last = 0, m;
      while ((m = URL_RE.exec(s))) {
        out += escapeText(s.slice(last, m.index), { ...ctx, noUrl: true });
        out += `\\url{${escUrl(m[0])}}`;
        use(pk, 'hyperref');
        last = m.index + m[0].length;
      }
      return out + escapeText(s.slice(last), { ...ctx, noUrl: true });
    }
  }
  let out = '';
  const chars = [...s];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const prev = i ? chars[i - 1] : (ctx.prevChar || ' ');
    let t;
    switch (ch) {
      case '\\': t = '\\textbackslash{}'; break;
      case '{': t = '\\{'; break;
      case '}': t = '\\}'; break;
      case '$': t = '\\$'; break;
      case '&': t = '\\&'; break;
      case '#': t = '\\#'; break;
      case '%': t = '\\%'; break;
      case '_': t = '\\_'; break;
      case '^': t = '\\textasciicircum{}'; break;
      case '~': t = '\\textasciitilde{}'; break;
      case '"': t = ctx.code ? '"' : (/[\s([{\u00a0—–-]/.test(prev) ? '``' : "''"); break;
      case '\u00a0': {
        const next = chars[i + 1];
        t = (prev && !/\s/.test(prev) && next && !/\s|\u00a0/.test(next)) ? '~' : ' ';
        break;
      }
      default: {
        const r = textChar(ch);
        if (r === null) t = ch;
        else {
          t = r;
          if (/\\(checkmark|square|blacksquare|boxtimes|mathbb)/.test(r)) use(pk, 'amssymb');
        }
      }
    }
    out += t;
  }
  return out;
}

// ================================================================== Lectura del HTML
/** Reglas CSS de clase (.xl65, p.MsoTitle…) → estilos en línea: Excel y Word dan formato con clases. */
function inlineClassStyles(doc) {
  const rules = new Map();
  const keep = /^(font-weight|font-style|text-decoration|text-decoration-line|vertical-align|text-align|font-family|display|mso-list|font-variant)$/;
  for (const st of doc.querySelectorAll('style')) {
    const css = st.textContent.replace(/<!--|-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = re.exec(css))) {
      const decls = parseStyle(m[2]);
      const picked = Object.entries(decls).filter(([k]) => keep.test(k));
      if (!picked.length) continue;
      for (const sel of m[1].split(',')) {
        const sm = sel.trim().match(/^([a-z0-9]*)\.([\w-]+)$/i);
        if (!sm) continue;
        const key = sm[2].toLowerCase();
        rules.set(key, [...(rules.get(key) || []), ...picked]);
      }
    }
  }
  if (!rules.size) return;
  for (const el of doc.body.querySelectorAll('[class]')) {
    const decl = [];
    for (const c of el.classList) for (const [k, v] of rules.get(c.toLowerCase()) || []) decl.push(`${k}:${v}`);
    if (decl.length) el.setAttribute('style', decl.join(';') + ';' + (el.getAttribute('style') || ''));
  }
}

/** Detecta de dónde viene el HTML pegado. */
export function detectSource(html) {
  if (!html) return 'text';
  if (/docs-internal-guid/.test(html)) return 'gdocs';
  if (/google-sheets-html-origin|data-sheets-/.test(html)) return 'gsheets';
  if (/urn:schemas-microsoft-com:office:excel|ProgId content=Excel/i.test(html)) return 'excel';
  if (/urn:schemas-microsoft-com:office:word|class=["']?Mso|mso-[a-z-]+:/i.test(html)) return 'word';
  if (/LibreOffice|OpenOffice/i.test(html)) return 'libreoffice';
  if (/<math[\s>]|class=["']?katex/i.test(html)) return 'web';
  return 'html';
}

export const SOURCE_LABELS = { word: 'Word', gdocs: 'Google Docs', excel: 'Excel', gsheets: 'Hojas de cálculo de Google', libreoffice: 'LibreOffice', web: 'Página web', html: 'Texto con formato', text: 'Texto plano' };

/** Analiza el HTML del portapapeles y devuelve el documento listo para convertir. */
export function parseClipboardHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  inlineClassStyles(doc);
  return doc;
}

// ------------------------------------------------------------------ Estilo de texto
function computeStyle(el, st) {
  const tag = el.localName;
  const css = parseStyle(el.getAttribute('style'));
  const s = { ...st };
  if (tag === 'b' || tag === 'strong') s.b = true;
  if (tag === 'i' || tag === 'em' || tag === 'cite' || tag === 'var' || tag === 'dfn') s.i = true;
  if (tag === 'u' || tag === 'ins') s.u = true;
  if (tag === 's' || tag === 'strike' || tag === 'del') s.s = true;
  if (tag === 'sup') { s.sup = true; s.sub = false; }
  if (tag === 'sub') { s.sub = true; s.sup = false; }
  if (tag === 'code' || tag === 'kbd' || tag === 'samp' || tag === 'tt') s.code = true;
  if (tag === 'a' && el.getAttribute('href') && !el.getAttribute('href').startsWith('#')) s.href = el.getAttribute('href');
  const fw = css['font-weight'];
  if (fw) { const n = parseInt(fw, 10); s.b = fw === 'bold' || fw === 'bolder' || (n >= 600); if (fw === 'normal' || fw === 'lighter' || (n && n < 600)) s.b = false; }
  const fs = css['font-style'];
  if (fs) s.i = /italic|oblique/.test(fs);
  const td = css['text-decoration'] || css['text-decoration-line'];
  if (td) { s.u = /underline/.test(td); s.s = /line-through/.test(td); }
  const va = css['vertical-align'];
  if (va) { s.sup = /super|top/.test(va) && va !== 'top'; s.sub = /sub/.test(va); if (va === 'baseline') { s.sup = s.sub = false; } }
  if (css['font-variant'] && /small-caps/.test(css['font-variant'])) s.sc = true;
  const ff = css['font-family'];
  if (ff) {
    s.symbol = /(^|[\s,"'])symbol($|[\s,"'])/i.test(ff) && !/segoe ui symbol/i.test(ff);
    s.code = /courier|consolas|monaco|menlo|monospace|lucida console|source code|fira code|jetbrains/i.test(ff) || (s.code && tag === 'code');
  }
  return s;
}
const styleKey = (s) => [s.b, s.i, s.u, s.s, s.sup, s.sub, s.code, s.sc, s.href || ''].map(x => x ? (x === true ? 1 : x) : 0).join('|');

function isBlockEl(el) {
  if (BLOCK_TAGS.has(el.localName)) return true;
  const d = parseStyle(el.getAttribute('style')).display;
  return d === 'block' || d === 'list-item' || d === 'table';
}
function hasBlockDescendant(el) {
  for (const c of el.querySelectorAll('*')) if (BLOCK_TAGS.has(c.localName)) return true;
  return false;
}

// ================================================================== Conversor
class Converter {
  constructor(opts) {
    this.o = { ...DEFAULT_OPTIONS, ...opts };
    this.pk = new Map();
    this.warnings = [];
    this.images = [];
    this.imgCount = 0;
    this.notes = new Map();      // <a> de referencia → elemento con el texto de la nota
    this.noteBodies = new Set(); // contenedores de notas (no se recorren como texto)
    this.stats = { headings: 0, paragraphs: 0, lists: 0, tables: 0, equations: 0, images: 0, footnotes: 0, links: 0 };
    this.tableCount = 0;
    this.skippedToc = false;
    this.mathFailed = 0;
  }

  warn(msg) { if (!this.warnings.includes(msg)) this.warnings.push(msg); }

  // ---------------------------------------------------------------- Notas al pie
  findFootnotes(root) {
    const byId = (id) => root.querySelector(`[id="${CSS.escape(id)}"]`) || root.querySelector(`a[name="${CSS.escape(id)}"]`);
    for (const a of root.querySelectorAll('a[href^="#"]')) {
      const id = decodeURIComponent(a.getAttribute('href').slice(1));
      if (!id) continue;
      const target = byId(id);
      if (!target || target === a || target.contains(a)) continue;
      // La referencia está antes que la nota (el enlace de vuelta, después)
      if (!(a.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      const own = a.getAttribute('id') || a.getAttribute('name');
      const css = (el) => parseStyle(el.getAttribute && el.getAttribute('style'));
      // Contenedor de la nota: el div de Word con mso-element:footnote, o el bloque que la contiene
      let box = target.closest('div[style*="mso-element"]');
      if (box && !/footnote|endnote/.test(css(box)['mso-element'] || '')) box = null;
      if (!box) box = target.closest('p, li, div');
      if (!box || box.contains(a)) continue;
      const back = own ? box.querySelector(`a[href="#${CSS.escape(own)}"]`) : null;
      const looksLikeNote = /ftn|edn|footnote|endnote|fn|cmnt|note/i.test(id + ' ' + (own || '')) || /^\[?\d+\]?$|^[*†‡]$/.test(a.textContent.trim());
      if (!back && !looksLikeNote) continue;
      if (/cmnt|_msocom/i.test(id)) { this.noteBodies.add(box); a.dataset.txSkip = '1'; continue; } // comentarios de revisión
      this.notes.set(a, { box, back });
      this.noteBodies.add(box);
    }
    // Listas de notas de Word: se recorren solo desde las referencias
    for (const el of root.querySelectorAll('div[style*="mso-element"]')) {
      const kind = parseStyle(el.getAttribute('style'))['mso-element'] || '';
      if (/footnote-list|endnote-list|comment-list|header|footer/.test(kind)) this.noteBodies.add(el);
    }
  }

  footnoteLatex(info) {
    const blocks = this.collect(info.box, {}, { skip: info.back });
    const text = blocks.map(b => b.type === 'para' ? this.inline(b.runs, { footnote: true }) : '').filter(Boolean).join(' ');
    this.stats.footnotes++;
    return `\\footnote{${text.replace(/^\s*\[?\d+\]?\s*/, '').trim()}}`;
  }

  // ---------------------------------------------------------------- Recorrido
  /** Devuelve la lista de bloques de un contenedor. */
  collect(container, st = {}, opts = {}) {
    const out = { blocks: [], runs: [], marker: '' };
    this.walk(container, st, out, opts);
    this.flush(out, null, opts);
    return this.postBlocks(out.blocks);
  }

  walk(parent, st, out, opts) {
    const nodes = [...parent.childNodes];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.nodeType === 8) { i = this.comment(nodes, i, out); continue; }
      if (n.nodeType === 3) {
        let text = n.data;
        if (!text) continue;
        if (st.symbol) text = fromSymbolFont(text);
        out.runs.push({ t: 'text', text, st });
        continue;
      }
      if (n.nodeType !== 1 || n === opts.skip) continue;
      this.element(n, st, out, opts);
    }
  }

  /** Comentarios condicionales de Word. Devuelve el índice desde donde seguir. */
  comment(nodes, i, out) {
    const data = nodes[i].data || '';
    if (/^\s*\[if gte msEquation/i.test(data)) {
      let eqs = [];
      try { eqs = ommlCommentToLatex(data); } catch (e) { eqs = []; }
      if (!eqs.length) { this.mathFailed++; out.runs.push({ t: 'raw', latex: '% (ecuación no reconocida)\n' }); }
      for (const e of eqs) {
        this.stats.equations++;
        out.runs.push(e.display ? { t: 'dmath', latex: e.latex, lines: e.lines } : { t: 'math', latex: e.latex });
        use(this.pk, 'amsmath');
        if (needsAmssymb(e.latex)) use(this.pk, 'amssymb');
      }
      return i;
    }
    // <![if !supportLists]> … <![endif]>, <![if !msEquation]> …: contenido alternativo de Word
    const m = data.match(/^\s*\[if !([\w]+)\]\s*$/i);
    if (m && !/^(vml|mso)$/i.test(m[1])) {
      let j = i + 1, text = '';
      for (; j < nodes.length; j++) {
        if (nodes[j].nodeType === 8 && /^\s*\[endif\]\s*$/i.test(nodes[j].data)) break;
        text += nodes[j].textContent || '';
      }
      if (/supportLists/i.test(m[1])) out.marker = (out.marker || '') + text;
      return j;
    }
    return i;
  }

  element(el, st, out, opts) {
    const tag = el.localName;
    if (SKIP_TAGS.has(tag) || el.dataset?.txSkip) return;
    if (this.noteBodies.has(el)) return;
    if (tag === 'math' || tag === 'mml:math' || tag === 'm:math') { this.mathml(el, out); return; }
    const css = parseStyle(el.getAttribute('style'));
    if (/ignore/i.test(css['mso-list'] || '')) { out.marker = (out.marker || '') + el.textContent; return; }
    if (css.display === 'none' || /all/i.test(css['mso-hide'] || '') || el.hasAttribute('hidden') || el.classList.contains('katex-html')) {
      for (const m of el.querySelectorAll('math')) this.mathml(m, out);
      return;
    }
    if (/^MsoToc/i.test(el.className || '') || /^MsoTocHeading/i.test(el.className || '')) { this.skippedToc = true; return; }
    if (this.notes.has(el)) { out.runs.push({ t: 'raw', latex: this.footnoteLatex(this.notes.get(el)) }); return; }

    if (tag === 'br') {
      if (/always/.test(css['page-break-before'] || css['break-before'] || '')) { this.flush(out, null, opts); out.blocks.push({ type: 'pagebreak' }); }
      else out.runs.push({ t: 'br' });
      return;
    }
    if (tag === 'img') { this.image(el, out); return; }
    if (tag === 'hr') {
      this.flush(out, null, opts);
      out.blocks.push(/always/.test(css['page-break-before'] || '') ? { type: 'pagebreak' } : { type: 'hr' });
      return;
    }
    if (/^h[1-6]$/.test(tag)) {
      this.flush(out, null, opts);
      const sub = { blocks: [], runs: [], marker: '' };
      this.walk(el, computeStyle(el, st), sub, opts);
      out.blocks.push({ type: 'heading', level: +tag[1], runs: sub.runs.filter(r => r.t !== 'dmath') });
      for (const b of sub.blocks) out.blocks.push(b);
      return;
    }
    if (tag === 'ul' || tag === 'ol') { this.flush(out, null, opts); out.blocks.push(this.list(el, st, opts)); return; }
    if (tag === 'li') { this.flush(out, null, opts); out.blocks.push({ type: 'list', ordered: el.parentElement?.localName === 'ol', items: [{ blocks: this.collect(el, computeStyle(el, st), opts), level: 1 }] }); return; }
    if (tag === 'table') { this.flush(out, null, opts); out.blocks.push(this.table(el, st, opts)); return; }
    if (tag === 'pre') { this.flush(out, null, opts); out.blocks.push({ type: 'code', text: el.textContent.replace(/\n$/, '') }); return; }
    if (tag === 'blockquote') { this.flush(out, null, opts); out.blocks.push({ type: 'quote', blocks: this.collect(el, st, opts) }); return; }

    const s2 = computeStyle(el, st);
    if (isBlockEl(el) || hasBlockDescendant(el)) {
      // Bloque (o un elemento en línea que envuelve bloques, como el <b> de Google Docs)
      this.flush(out, null, opts);
      const sub = { blocks: [], runs: [], marker: '' };
      this.walk(el, s2, sub, opts);
      this.flush(sub, isBlockEl(el) ? this.paraMeta(el, css, sub) : null, opts);
      for (const b of sub.blocks) out.blocks.push(b);
      return;
    }
    this.walk(el, s2, out, opts);
  }

  paraMeta(el, css, sub) {
    const meta = {};
    const align = (el.getAttribute('align') || css['text-align'] || '').toLowerCase();
    if (align === 'center' || align === 'right') meta.align = align;
    const cls = el.className || '';
    if (/MsoTitle/i.test(cls)) meta.title = true;
    if (/MsoSubtitle/i.test(cls)) meta.subtitle = true;
    if (/MsoCaption/i.test(cls)) meta.caption = true;
    if (/MsoQuote|MsoIntenseQuote/i.test(cls)) meta.quote = true;
    const ml = css['mso-list'];
    if (ml && !/ignore/i.test(ml)) {
      const m = ml.match(/(l\d+)\s+level(\d+)/i);
      if (m) meta.list = { id: m[1], level: +m[2], marker: (sub.marker || '').replace(/[\s\u00a0]+/g, ' ').trim() };
    }
    return meta;
  }

  mathml(el, out) {
    const { latex, display } = mathmlToLatex(el);
    if (!latex) return;
    this.stats.equations++;
    use(this.pk, 'amsmath');
    if (needsAmssymb(latex)) use(this.pk, 'amssymb');
    out.runs.push(display ? { t: 'dmath', latex, lines: [latex] } : { t: 'math', latex });
  }

  image(el, out) {
    const src = el.getAttribute('data-tx-src') || el.getAttribute('src') || '';
    const cls = el.className || '';
    if (/mwe-math-fallback/.test(cls)) { // Wikipedia: la imagen de la fórmula trae el TeX en alt
      if (el.closest('.mwe-math-element')?.querySelector('math')) return; // ya se usó el MathML
      const alt = (el.getAttribute('alt') || '').replace(/^\{\\displaystyle\s*/, '').replace(/\}$/, '').trim();
      if (alt) { this.stats.equations++; use(this.pk, 'amsmath'); out.runs.push(/block/.test(cls) ? { t: 'dmath', latex: alt, lines: [alt] } : { t: 'math', latex: alt }); }
      return;
    }
    const w = parseFloat(el.getAttribute('width') || parseStyle(el.getAttribute('style')).width || '0');
    if (w && w < 24) return; // íconos
    out.runs.push({ t: 'img', src, alt: el.getAttribute('alt') || '', width: w || 0 });
  }

  /** Cierra el párrafo en curso. */
  flush(out, meta, opts = {}) {
    const runs = out.runs;
    out.runs = [];
    const marker = out.marker;
    out.marker = '';
    if (!runs.length) return;
    meta = meta || {};
    // Se separa en párrafos de texto, ecuaciones en bloque e imágenes
    let seg = [];
    const pushSeg = () => {
      if (seg.some(r => (r.t === 'text' && r.text.replace(/[\s\u00a0\u200b]+/g, '')) || r.t === 'math' || r.t === 'raw')) {
        out.blocks.push({ type: 'para', runs: seg, meta: { ...meta, list: meta.list ? { ...meta.list, marker: meta.list.marker || marker } : null } });
      }
      seg = [];
    };
    for (const r of runs) {
      if (r.t === 'dmath') { pushSeg(); out.blocks.push({ type: 'math', latex: r.latex, lines: r.lines, meta }); }
      else if (r.t === 'img') { pushSeg(); out.blocks.push(this.figure(r, opts)); }
      else seg.push(r);
    }
    pushSeg();
  }

  figure(r, opts) {
    this.imgCount++;
    this.stats.images++;
    const n = this.imgCount;
    let ext = 'png';
    const dm = r.src.match(/^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,/i);
    if (dm) ext = dm[1].toLowerCase().replace('jpeg', 'jpg').replace('svg+xml', 'svg');
    else { const em = r.src.split(/[?#]/)[0].match(/\.(png|jpe?g|gif|bmp|webp|pdf|eps)$/i); if (em) ext = em[1].toLowerCase().replace('jpeg', 'jpg'); }
    if (ext === 'gif' || ext === 'webp' || ext === 'svg' || ext === 'bmp') ext = 'png';
    const name = `imagen-${n}`;
    const path = `${this.o.figureDir}/${name}.${ext}`;
    let embedded = false;
    if (dm && !opts.inTable) {
      try {
        const bin = atob(r.src.slice(r.src.indexOf(',') + 1));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        this.images.push({ path, blob: new Blob([bytes], { type: 'image/' + dm[1].toLowerCase() }), needsConvert: !/png|jpe?g/i.test(dm[1]) });
        embedded = true;
      } catch (e) { /* imagen ilegible */ }
    }
    if (!embedded) this.warn('Algunas imágenes no vienen dentro del portapapeles: guardalas en la carpeta figuras/ con el nombre que figura en \\includegraphics.');
    const width = r.width ? Math.min(1, Math.max(0.2, Math.round((r.width / 620) * 20) / 20)) : 0.8;
    use(this.pk, 'graphicx');
    return { type: 'figure', path, name, width, alt: r.alt, src: r.src, embedded };
  }

  // ---------------------------------------------------------------- Listas
  list(el, st, opts) {
    const ordered = el.localName === 'ol';
    const items = [];
    let style = (parseStyle(el.getAttribute('style'))['list-style-type'] || el.getAttribute('type') || '').toLowerCase();
    for (const c of el.children) {
      const tag = c.localName;
      if (tag === 'li') {
        const lvl = parseInt(c.getAttribute('aria-level') || '0', 10) || 0;
        if (!style) style = (parseStyle(c.getAttribute('style'))['list-style-type'] || '').toLowerCase();
        items.push({ blocks: this.collect(c, computeStyle(c, st), opts), level: lvl });
      } else if (tag === 'ul' || tag === 'ol') {
        const nested = this.list(c, st, opts);
        if (items.length) items[items.length - 1].blocks.push(nested);
        else items.push({ blocks: [nested], level: 0 });
      } else {
        const b = this.collect(c, st, opts);
        if (b.length) items.push({ blocks: b, level: 0 });
      }
    }
    // Google Docs puede dejar todos los ítems al mismo nivel con aria-level distinto
    const levels = new Set(items.map(i => i.level).filter(Boolean));
    let block = { type: 'list', ordered, style: styleFromCss(style, ordered), start: parseInt(el.getAttribute('start') || '1', 10) || 1, items };
    if (levels.size > 1) {
      const roots = nestByLevel(items.map(i => ({ ...i, level: i.level || 1, ordered, style: block.style, start: block.start })));
      block = roots.length === 1 ? roots[0] : { type: 'group', blocks: roots };
    }
    this.stats.lists++;
    return block;
  }

  // ---------------------------------------------------------------- Tablas
  table(el, st, opts) {
    const rows = [];
    let caption = '';
    const cap = [...el.children].find(c => c.localName === 'caption');
    if (cap) caption = this.inline(this.collect(cap, st, opts).flatMap(b => b.runs || []), {});
    const trs = [...el.querySelectorAll('tr')].filter(tr => tr.closest('table') === el);
    for (const tr of trs) {
      const cells = [];
      for (const td of tr.children) {
        if (td.localName !== 'td' && td.localName !== 'th') continue;
        const css = parseStyle(td.getAttribute('style'));
        if (css.display === 'none') continue;
        const blocks = this.collect(td, computeStyle(td, st), { ...opts, inTable: true });
        let align = (td.getAttribute('align') || css['text-align'] || '').toLowerCase();
        if (!align) {
          const p = td.querySelector('p[align], p[style*="text-align"], div[align]');
          if (p) align = (p.getAttribute('align') || parseStyle(p.getAttribute('style'))['text-align'] || '').toLowerCase();
        }
        cells.push({
          latex: this.cellLatex(blocks, false),
          latexPar: this.cellLatex(blocks, true),
          colspan: parseInt(td.getAttribute('colspan') || '1', 10) || 1,
          rowspan: parseInt(td.getAttribute('rowspan') || '1', 10) || 1,
          align: { left: 'l', center: 'c', right: 'r', justify: 'l' }[align] || '',
          header: td.localName === 'th',
        });
      }
      if (cells.length) rows.push({ cells, header: tr.parentElement?.localName === 'thead' });
    }
    this.stats.tables++;
    this.tableCount++;
    let headerRows = 0;
    while (headerRows < rows.length && (rows[headerRows].header || rows[headerRows].cells.every(c => c.header))) headerRows++;
    if (!headerRows && this.o.tableHeader && rows.length > 1) headerRows = 1;
    return { type: 'table', rows, headerRows, caption, n: this.tableCount };
  }

  cellLatex(blocks, par) {
    const parts = [];
    for (const b of blocks) {
      if (b.type === 'para') parts.push(this.inline(b.runs, { table: true, par }));
      else if (b.type === 'math') parts.push(`$\\displaystyle ${b.latex.replace(/\\\\/g, ' ')}$`);
      else if (b.type === 'list') {
        if (par) parts.push(this.emitList(b, 0, { table: true }).join('\n'));
        else parts.push(b.items.map(it => it.blocks.map(x => x.type === 'para' ? this.inline(x.runs, { table: true }) : '').join(' ')).join('; '));
      } else if (b.type === 'figure') parts.push(par ? `\\includegraphics[width=\\linewidth]{${b.path.replace(/\.(png|jpe?g|pdf)$/i, '')}}` : '[imagen]');
      else if (b.type === 'heading') parts.push(this.inline(b.runs, { table: true }));
      else if (b.type === 'table') parts.push('[tabla anidada]');
    }
    return parts.filter(Boolean).join(par ? ' \\newline ' : ' ');
  }

  // ---------------------------------------------------------------- Posproceso de bloques
  postBlocks(blocks) {
    // Listas de Word: párrafos con mso-list → listas anidadas
    const out = [];
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.type === 'para' && b.meta?.list) {
        const run = [];
        while (i < blocks.length && blocks[i].type === 'para' && blocks[i].meta?.list) run.push(blocks[i++]);
        i--;
        const lists = wordList(run);
        out.push(...lists);
        this.stats.lists += lists.length;
        continue;
      }
      out.push(b);
    }
    // Títulos de tablas y figuras («Tabla 1: …») en el párrafo de antes o de después
    for (let i = 0; i < out.length; i++) {
      const b = out[i];
      if (b.type !== 'table' && b.type !== 'figure') continue;
      const re = b.type === 'table' ? TABLE_CAPTION : FIGURE_CAPTION;
      for (const j of b.type === 'table' ? [i - 1, i + 1] : [i + 1, i - 1]) {
        const p = out[j];
        if (!p || p.type !== 'para' || b.caption) continue;
        const text = runsText(p.runs);
        if (!re.test(text) && !(p.meta?.caption && text.length < 300)) continue;
        b.caption = this.inline(stripPrefix(p.runs, re).map(r => r.t === 'text' ? { ...r, st: { sup: r.st.sup, sub: r.st.sub, code: r.st.code } } : r), {});
        out[j] = null;
        break;
      }
    }
    return out.filter(Boolean);
  }

  // ================================================================ Emisión
  inline(runs, ctx = {}) {
    // Unir fragmentos consecutivos con el mismo formato
    const merged = [];
    for (const r of runs) {
      if (r.t === 'text') {
        const text = r.text.replace(/[ \t\r\n\f]+/g, ' ');
        const st = ctx.heading ? { ...r.st, b: false } : r.st;
        const last = merged[merged.length - 1];
        if (last && last.t === 'text' && styleKey(last.st) === styleKey(st)) last.text += text;
        else merged.push({ t: 'text', text, st });
      } else merged.push(r);
    }
    // Hojas: texto ya escapado con su formato (los espacios de los bordes van sin formato)
    const leaves = [];
    let lastChar = ' ';
    const endsWithSpace = () => { const l = leaves[leaves.length - 1]; return !l || / $|\n$/.test(l.latex); };
    merged.forEach((r, idx) => {
      if (r.t === 'text') {
        let text = r.text;
        if (endsWithSpace()) text = text.replace(/^[ \u00a0]+/, '');
        if (idx === merged.length - 1) text = text.replace(/[ \u00a0]+$/, '');
        if (!text) return;
        const lead = text.match(/^ */)[0], trail = text.match(/ *$/)[0];
        const core = text.slice(lead.length, text.length - trail.length);
        if (lead) leaves.push({ latex: ' ', st: {} });
        if (core) {
          const st = r.st;
          leaves.push({ latex: escapeText(core, { keepLatex: this.o.keepLatex && !st.code, code: st.code, pk: this.pk, prevChar: lastChar }), text: core, st });
          lastChar = core.slice(-1);
        }
        if (trail) { leaves.push({ latex: ' ', st: {} }); lastChar = ' '; }
      } else if (r.t === 'math') { leaves.push({ latex: `$${r.latex}$`, st: {} }); lastChar = '$'; }
      else if (r.t === 'raw') { leaves.push({ latex: r.latex, st: {} }); lastChar = 'x'; }
      else if (r.t === 'br') {
        const br = ctx.table ? (ctx.par ? ' \\newline ' : ' ') : (ctx.heading || ctx.footnote) ? ' ' : ' \\\\\n';
        leaves.push({ latex: br, st: {} });
        lastChar = ' ';
      }
    });
    let out = this.tree(leaves, ['href', 'b', 'i', 'u', 's', 'sc', 'code', 'sup', 'sub']);
    out = out.replace(/[ \t]+$/g, '').replace(/^\s*(\\\\\s*)+/, '').replace(/(\s*\\\\\s*)+$/, '').replace(/[ \t]{2,}/g, ' ');
    return out.trim();
  }

  /** Agrupa hojas seguidas con el mismo formato: \emph{C\textsubscript{L}} en lugar de \emph{C}\emph{\u2026}. */
  tree(leaves, attrs) {
    if (!attrs.length) return leaves.map(l => l.latex).join('');
    const [a, ...rest] = attrs;
    let out = '';
    for (let i = 0; i < leaves.length;) {
      const v = leaves[i].st[a];
      let j = i + 1;
      while (j < leaves.length && leaves[j].st[a] === v) j++;
      const group = leaves.slice(i, j);
      const inner = this.tree(group, rest);
      out += v ? this.wrapAttr(a, v, inner, group) : inner;
      i = j;
    }
    return out;
  }

  wrapAttr(a, v, s, group) {
    switch (a) {
      case 'b': return `\\textbf{${s}}`;
      case 'i': return `\\emph{${s}}`;
      case 'u': return `\\underline{${s}}`;
      case 's': use(this.pk, 'ulem', 'normalem'); return `\\sout{${s}}`;
      case 'sc': return `\\textsc{${s}}`;
      case 'code': return `\\texttt{${s}}`;
      case 'sup': return `\\textsuperscript{${s}}`;
      case 'sub': return `\\textsubscript{${s}}`;
      case 'href': {
        const href = String(v).trim();
        if (/^(javascript|data):/i.test(href)) return s;
        this.stats.links++;
        use(this.pk, 'hyperref');
        const plain = group.map(l => l.text ?? l.latex).join('').trim();
        if (plain === href || plain === href.replace(/^mailto:/, '')) return /^mailto:/.test(href) ? `\\href{${escUrl(href)}}{${s}}` : `\\url{${escUrl(href)}}`;
        return `\\href{${escUrl(href)}}{${s.replace(/\\url\{([^}]*)\}/g, '$1')}}`;
      }
      default: return s;
    }
  }

  headingCmd(level, minLevel) {
    const baseIdx = LEVELS.indexOf(this.o.headingBase);
    const idx = Math.min(LEVELS.length - 1, (baseIdx < 0 ? 2 : baseIdx) + (level - minLevel));
    return LEVELS[idx];
  }

  emit(blocks, ctx = {}) {
    const minLevel = Math.min(...blocks.filter(b => b.type === 'heading').map(b => b.level), 9);
    const parts = [];
    let center = null;
    const closeCenter = () => {
      if (!center) return;
      const env = center.align === 'right' ? 'flushright' : 'center';
      parts.push(`\\begin{${env}}\n${center.paras.join('\n\n')}\n\\end{${env}}`);
      center = null;
    };
    for (const b of blocks) {
      if (b.type === 'para' && b.meta?.align && !ctx.list && !b.meta.title) {
        const text = this.inline(b.runs);
        if (!text) continue;
        this.stats.paragraphs++;
        if (center && center.align !== b.meta.align) closeCenter();
        if (!center) center = { align: b.meta.align, paras: [] };
        center.paras.push(text);
        continue;
      }
      closeCenter();
      const s = this.emitBlock(b, ctx, minLevel);
      if (s) parts.push(s);
    }
    closeCenter();
    return parts.join('\n\n');
  }

  emitBlock(b, ctx, minLevel) {
    switch (b.type) {
      case 'heading': {
        let text = this.inline(b.runs, { heading: true });
        if (this.o.stripHeadingNumbers) text = text.replace(/^\s*(\d{1,2}(\.\d{1,2})*\.?|\d{1,2}\)|[IVX]{1,4}\.)\s+(?=\S)/, '');
        if (!text) return '';
        this.stats.headings++;
        return `\\${this.headingCmd(b.level, minLevel)}${this.o.numberedHeadings ? '' : '*'}{${text}}`;
      }
      case 'para': {
        const text = this.inline(b.runs);
        if (!text) return '';
        this.stats.paragraphs++;
        if (b.meta?.title) return `\\begin{center}\n  {\\Large\\bfseries ${text}\\par}\n\\end{center}`;
        if (b.meta?.subtitle) return `\\begin{center}\n  {\\large ${text}\\par}\n\\end{center}`;
        if (b.meta?.quote) return `\\begin{quote}\n${text}\n\\end{quote}`;
        return text;
      }
      case 'list': return this.emitList(b, 0, ctx).join('\n');
      case 'group': return b.blocks.map(x => this.emitBlock(x, ctx, minLevel)).filter(Boolean).join('\n\n');
      case 'table': return this.emitTable(b);
      case 'math': return this.emitMath(b);
      case 'figure': return this.emitFigure(b);
      case 'code': return `\\begin{verbatim}\n${b.text}\n\\end{verbatim}`;
      case 'quote': return `\\begin{quote}\n${this.emit(b.blocks, ctx)}\n\\end{quote}`;
      case 'hr': return '\\noindent\\rule{\\linewidth}{0.4pt}';
      case 'pagebreak': return '\\newpage';
      default: return '';
    }
  }

  emitMath(b) {
    use(this.pk, 'amsmath');
    const lines = (b.lines && b.lines.length ? b.lines : [b.latex]).map(l => l.trim()).filter(Boolean);
    const star = this.o.mathNumbered ? '' : '*';
    if (lines.length === 1) return `\\begin{equation${star}}\n  ${lines[0]}\n\\end{equation${star}}`;
    const env = lines.some(l => l.includes('&')) ? 'align' : 'gather';
    return `\\begin{${env}${star}}\n  ${lines.join(' \\\\\n  ')}\n\\end{${env}${star}}`;
  }

  emitFigure(b) {
    use(this.pk, 'graphicx');
    use(this.pk, 'float');
    const caption = b.caption || (b.alt ? escapeText(b.alt, { pk: this.pk }) : 'Descripción de la figura.');
    const file = b.path.replace(/\.(png|jpe?g|pdf)$/i, '');
    return [
      '\\begin{figure}[H]',
      '  \\centering',
      `  \\includegraphics[width=${b.width === 1 ? '' : b.width}\\linewidth]{${file}}${b.embedded ? '' : `  % guardá la imagen como ${b.path}`}`,
      `  \\caption{${caption}}`,
      `  \\label{fig:${slug(b.caption ? plainOf(b.caption) : b.name) || b.name}}`,
      '\\end{figure}',
    ].join('\n');
  }

  emitList(b, depth, ctx = {}) {
    const ind = '  '.repeat(depth);
    const env = b.ordered ? 'enumerate' : 'itemize';
    const optsList = [];
    if (b.ordered) {
      const label = enumLabel(b.style, depth);
      if (label) optsList.push(`label=${label}`);
      if (b.start && b.start !== 1) optsList.push(`start=${b.start}`);
    }
    if (optsList.length) use(this.pk, 'enumitem');
    const lines = [`${ind}\\begin{${env}}${optsList.length ? `[${optsList.join(', ')}]` : ''}`];
    for (const it of b.items) {
      const inner = [];
      for (const ib of it.blocks) {
        if (ib.type === 'list') inner.push({ list: ib });
        else if (ib.type === 'group') for (const g of ib.blocks) inner.push({ list: g });
        else {
          const s = ib.type === 'para' ? this.inline(ib.runs, { table: ctx.table, par: ctx.table }) : this.emitBlock(ib, { ...ctx, list: true }, 1);
          if (s) inner.push({ text: s });
        }
      }
      const first = inner.findIndex(x => x.text !== undefined);
      if (first < 0) lines.push(`${ind}  \\item`);
      inner.forEach((x, k) => {
        if (x.list) lines.push(...this.emitList(x.list, depth + 1, ctx));
        else if (k === first) lines.push(`${ind}  \\item ${x.text.replace(/\n/g, `\n${ind}    `)}`);
        else lines.push(`${ind}    ${x.text.replace(/\n/g, `\n${ind}    `)}`);
      });
    }
    lines.push(`${ind}\\end{${env}}`);
    return lines;
  }

  emitTable(b) {
    return renderTable({ rows: b.rows, headerRows: b.headerRows, caption: b.caption, n: b.n }, this.o, this.pk);
  }
}

// ------------------------------------------------------------------ Listas: ayudas
function styleFromCss(style, ordered) {
  if (!ordered) return '';
  if (/lower-alpha|lower-latin/.test(style) || style === 'a') return 'a.';
  if (/upper-alpha|upper-latin/.test(style) || style === 'A') return 'A.';
  if (/lower-roman/.test(style) || style === 'i') return 'i.';
  if (/upper-roman/.test(style) || style === 'I') return 'I.';
  return '';
}

/** Marcador de Word ("1.", "a)", "·", "o", "§") → {ordered, style, start} */
function markerInfo(marker) {
  const m = (marker || '').replace(/\u00a0/g, ' ').trim();
  let r;
  if ((r = m.match(/^\(?(\d+)([.)\]]?)\)?$/))) return { ordered: true, style: (m.startsWith('(') ? '(1)' : '1' + (r[2] || '.')), start: +r[1] };
  if ((r = m.match(/^\(?([ivxlc]+)([.)])$/))) return { ordered: true, style: (m.startsWith('(') ? '(i)' : 'i' + r[2]), start: romanToInt(r[1]), roman: true };
  if ((r = m.match(/^\(?([IVXLC]+)([.)])$/))) return { ordered: true, style: 'I' + r[2], start: romanToInt(r[1].toLowerCase()), roman: true };
  if ((r = m.match(/^\(?([a-z])([.)])$/))) return { ordered: true, style: (m.startsWith('(') ? '(a)' : 'a' + r[2]), start: r[1].charCodeAt(0) - 96 };
  if ((r = m.match(/^\(?([A-Z])([.)])$/))) return { ordered: true, style: 'A' + r[2], start: r[1].charCodeAt(0) - 64 };
  return { ordered: false, style: '', start: 1 };
}
function romanToInt(s) {
  const v = { i: 1, v: 5, x: 10, l: 50, c: 100 };
  let n = 0;
  for (let i = 0; i < s.length; i++) { const a = v[s[i]], b = v[s[i + 1]] || 0; n += a < b ? -a : a; }
  return n || 1;
}

/** Opción label= de enumitem cuando el estilo de numeración difiere del de LaTeX. */
function enumLabel(style, depth) {
  const DEFAULT = ['1.', '(a)', 'i.', 'A.'];
  if (!style || style === DEFAULT[depth]) return '';
  const map = { '1.': '\\arabic*.', '1)': '\\arabic*)', '(1)': '(\\arabic*)', 'a.': '\\alph*.', 'a)': '\\alph*)', '(a)': '(\\alph*)', 'A.': '\\Alph*.', 'A)': '\\Alph*)', 'i.': '\\roman*.', 'i)': '\\roman*)', '(i)': '(\\roman*)', 'I.': '\\Roman*.', 'I)': '\\Roman*)' };
  return map[style] || '';
}

/** Ítems con nivel ([{level, ordered, style, start, listId, blocks}]) → listas anidadas. */
function nestByLevel(items) {
  const roots = [];
  const stack = [];
  const newList = (it) => ({ type: 'list', ordered: !!it.ordered, style: it.style || '', start: it.start || 1, items: [] });
  const attach = (top, sub) => {
    if (!top) { roots.push(sub); return; }
    const parentItem = top.list.items[top.list.items.length - 1];
    if (parentItem) parentItem.blocks.push(sub); else top.list.items.push({ blocks: [sub] });
  };
  for (const it of items) {
    while (stack.length && it.level < stack[stack.length - 1].level) stack.pop();
    let top = stack[stack.length - 1];
    const other = top && it.level === top.level && (top.list.ordered !== !!it.ordered || (stack.length === 1 && it.listId && top.listId && it.listId !== top.listId));
    if (other) stack.pop();
    if (other || !top || it.level > top.level) {
      const sub = newList(it);
      attach(stack[stack.length - 1], sub);
      stack.push({ level: it.level, list: sub, listId: it.listId });
      top = stack[stack.length - 1];
    }
    top.list.items.push({ blocks: [...it.blocks] });
  }
  return roots;
}

function wordList(paras) {
  const items = paras.map(p => {
    const info = markerInfo(p.meta.list.marker);
    return { level: p.meta.list.level, listId: p.meta.list.id, ordered: info.ordered, style: info.style, start: info.start, roman: info.roman, blocks: [{ type: 'para', runs: p.runs, meta: {} }] };
  });
  // "i." en el primer ítem de un nivel es romano; en una lista a, b, c… es la letra i
  for (let k = 1; k < items.length; k++) {
    if (items[k].roman && items[k - 1].level === items[k].level && /^[a-h]/i.test(items[k - 1].style) && items[k - 1].style.length === 2) {
      items[k].style = items[k - 1].style;
    }
  }
  return nestByLevel(items);
}

function runsText(runs) { return runs.map(r => r.t === 'text' ? r.text : r.t === 'math' ? 'x' : '').join('').replace(/\s+/g, ' ').trim(); }

function stripPrefix(runs, re) {
  const text = runs.map(r => r.t === 'text' ? r.text : '').join('');
  const lead = text.match(/^\s*/)[0].length;
  const m = text.slice(lead).match(re);
  let cut = lead + (m ? m[0].length : 0);
  const out = [];
  for (const r of runs) {
    if (cut > 0 && r.t === 'text') {
      if (r.text.length <= cut) { cut -= r.text.length; continue; }
      out.push({ ...r, text: r.text.slice(cut) });
      cut = 0;
    } else out.push(r);
  }
  return out;
}

// ================================================================== Tablas
const isNumeric = (s) => /^[\s(]*[-+−±~≈<>≤≥]?\s*[$€]?\s*\d[\d.,\s]*(\d|%)?\s*([eE×x]\s*10\^?[-+−]?\d+)?\s*(%|\))?\s*$/.test(s.replace(/\\,|~|\$|\\%/g, ' ').replace(/\\textminus\{\}/g, '-')) && /\d/.test(s);

/**
 * Tabla → LaTeX. model: { rows: [{cells: [{latex, latexPar?, colspan, rowspan, align?}]}], headerRows, caption, n }
 * Celdas combinadas → \multicolumn y \multirow. Columnas de texto largo → tabularx.
 */
export function renderTable(model, opts = {}, pk = new Map()) {
  const o = { ...DEFAULT_OPTIONS, ...opts };
  const grid = boxes(model.rows);
  let { placed, nrows, ncols } = grid;
  if (!nrows || !ncols) return '';
  // Filas y columnas vacías (Excel suele copiar celdas sobrantes)
  const filled = (p) => !!plainOf(p.cell.latex || '');
  const keepRow = [], keepCol = [];
  for (let r = 0; r < nrows; r++) keepRow[r] = placed.some(p => filled(p) && r >= p.r && r < p.r + p.rs) || placed.some(p => p.r < r && p.r + p.rs > r);
  for (let c = 0; c < ncols; c++) keepCol[c] = placed.some(p => filled(p) && c >= p.c && c < p.c + p.cs);
  const rmap = [], cmap = [];
  let k = 0; for (let r = 0; r < nrows; r++) rmap[r] = keepRow[r] ? k++ : -1;
  const NR = k; k = 0;
  for (let c = 0; c < ncols; c++) cmap[c] = keepCol[c] ? k++ : -1;
  const NC = k;
  if (!NR || !NC) return '';
  placed = placed.map(p => {
    let r0 = -1, rs = 0, c0 = -1, cs = 0;
    for (let r = p.r; r < p.r + p.rs; r++) if (rmap[r] >= 0) { if (r0 < 0) r0 = rmap[r]; rs++; }
    for (let c = p.c; c < p.c + p.cs; c++) if (cmap[c] >= 0) { if (c0 < 0) c0 = cmap[c]; cs++; }
    return r0 < 0 || c0 < 0 ? null : { ...p, r: r0, c: c0, rs, cs };
  }).filter(Boolean);
  let headerRows = Math.min(model.headerRows ?? (o.tableHeader ? 1 : 0), NR - 1);
  if (model.headerRows != null) { // reajustar si se quitaron filas del encabezado
    headerRows = 0;
    for (let r = 0; r < Math.min(model.headerRows, nrows); r++) if (rmap[r] >= 0) headerRows++;
    headerRows = Math.min(headerRows, NR - 1);
  }
  // Un encabezado con celdas combinadas hacia abajo abarca también las filas siguientes
  for (let changed = true; changed && headerRows;) {
    changed = false;
    for (const p of placed) if (p.r < headerRows && p.r + p.rs > headerRows && p.r + p.rs < NR) { headerRows = p.r + p.rs; changed = true; }
  }
  const at = [];
  for (const p of placed) for (let i = 0; i < p.rs; i++) for (let j = 0; j < p.cs; j++) { (at[p.r + i] = at[p.r + i] || [])[p.c + j] = p; }

  // Tipo de columna
  const cols = [];
  for (let c = 0; c < NC; c++) {
    const body = placed.filter(p => p.c === c && p.cs === 1 && p.r >= headerRows);
    const texts = body.map(p => plainOf(p.cell.latex || '')).filter(Boolean);
    const numeric = texts.length > 0 && texts.filter(isNumeric).length / texts.length >= 0.6;
    const aligns = body.map(p => p.cell.align).filter(Boolean);
    const count = (a) => aligns.filter(x => x === a).length;
    let align = 'l';
    if (aligns.length >= Math.max(1, body.length / 2)) align = ['l', 'c', 'r'].sort((a, b) => count(b) - count(a))[0];
    else if (numeric) align = 'c';
    const maxLen = Math.max(0, ...placed.filter(p => p.c === c && p.cs === 1).map(p => plainOf(p.cell.latex || '').length));
    const hasPar = body.some(p => p.cell.latexPar && p.cell.latexPar !== p.cell.latex && /\\newline|\\begin\{itemize|\\begin\{enumerate|\\includegraphics/.test(p.cell.latexPar));
    cols.push({ align, maxLen, hasPar, numeric });
  }
  const total = cols.reduce((s, c) => s + c.maxLen + 3, 0);
  const useX = cols.some(c => c.hasPar) || (total > 80 && cols.some(c => c.maxLen > 30));
  if (useX) {
    for (const c of cols) c.x = c.hasPar || (c.maxLen > 30 && !c.numeric) || (c.maxLen > 22 && total > 110);
    if (!cols.some(c => c.x)) cols.reduce((a, b) => (b.maxLen > a.maxLen ? b : a)).x = true;
  }
  const grid_ = o.tableStyle === 'grid';
  const colSpec = cols.map(c => {
    if (!c.x) return c.align;
    use(pk, 'array');
    return { l: '>{\\raggedright\\arraybackslash}X', c: '>{\\centering\\arraybackslash}X', r: '>{\\raggedleft\\arraybackslash}X' }[c.align];
  });
  const spec = grid_ ? `|${colSpec.join('|')}|` : colSpec.join(' ');
  const mcAlign = (c0, cs, a) => grid_ ? `${c0 === 0 ? '|' : ''}${a}|` : a;

  const lines = [];
  const rule = (r) => { // regla horizontal debajo de la fila r (estilo con bordes)
    const ends = [];
    for (let c = 0; c < NC; c++) { const p = at[r]?.[c]; ends.push(!p || p.r + p.rs - 1 === r); }
    if (ends.every(Boolean)) return '\\hline';
    const segs = [];
    for (let c = 0; c < NC; c++) {
      if (!ends[c]) continue;
      let e = c; while (e + 1 < NC && ends[e + 1]) e++;
      segs.push(`\\cline{${c + 1}-${e + 1}}`); c = e;
    }
    return segs.join(' ');
  };
  if (grid_) lines.push('\\hline'); else { lines.push('\\toprule'); use(pk, 'booktabs'); }
  for (let r = 0; r < NR; r++) {
    const cells = [];
    for (let c = 0; c < NC;) {
      const p = at[r]?.[c];
      if (!p) { cells.push(''); c++; continue; }
      const col = cols[c];
      if (p.r === r && p.c === c) {
        let content = (col.x && p.cs === 1 && p.cell.latexPar) ? p.cell.latexPar : (p.cell.latex || '');
        if (p.rs > 1) { content = `\\multirow{${p.rs}}{${col.x && p.cs === 1 ? '=' : '*'}}{${content}}`; use(pk, 'multirow'); }
        if (p.cs > 1) content = `\\multicolumn{${p.cs}}{${mcAlign(c, p.cs, r < headerRows ? 'c' : (p.cell.align || 'c'))}}{${content}}`;
        cells.push(content);
      } else {
        cells.push(p.cs > 1 ? `\\multicolumn{${p.cs}}{${mcAlign(c, p.cs, 'c')}}{}` : '');
      }
      c += p.cs;
    }
    lines.push(cells.join(' & ') + ' \\\\');
    if (grid_) lines.push(rule(r));
    else if (headerRows && r < headerRows - 1) {
      const cm = placed.filter(p => p.r === r && p.cs > 1 && p.r + p.rs - 1 === r).map(p => `\\cmidrule(lr){${p.c + 1}-${p.c + p.cs}}`);
      if (cm.length) lines.push(cm.join(' '));
    } else if (headerRows && r === headerRows - 1) lines.push('\\midrule');
  }
  if (!grid_) lines.push('\\bottomrule');

  const env = useX ? 'tabularx' : 'tabular';
  if (useX) use(pk, 'tabularx');
  const head = useX ? `\\begin{tabularx}{\\linewidth}{${spec}}` : `\\begin{tabular}{${spec}}`;
  const body = [head, ...lines.map(l => '  ' + l), `\\end{${env}}`];
  const small = NC >= 7 ? ['\\small'] : [];
  if (o.tableFloat) {
    use(pk, 'float');
    const caption = model.caption || 'Descripción de la tabla.';
    const label = `tab:${slug(model.caption ? plainOf(model.caption) : '') || 'tabla-' + (model.n || 1)}`;
    return ['\\begin{table}[H]', '  \\centering', ...small.map(s => '  ' + s), `  \\caption{${caption}}`, `  \\label{${label}}`, ...body.map(l => '  ' + l), '\\end{table}'].join('\n');
  }
  return ['\\begin{center}', ...small.map(s => '  ' + s), ...body.map(l => '  ' + l), '\\end{center}'].join('\n');
}

/** Ubica las celdas (con sus combinaciones) en una grilla. */
function boxes(rows) {
  const occ = [];
  const placed = [];
  const nrows = rows.length;
  rows.forEach((row, r) => {
    occ[r] = occ[r] || [];
    let c = 0;
    for (const cell of row.cells) {
      while (occ[r][c]) c++;
      const cs = Math.max(1, Math.min(50, cell.colspan | 0 || 1));
      const rs = Math.max(1, Math.min(nrows - r, cell.rowspan | 0 || 1));
      placed.push({ cell, r, c, cs, rs });
      for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) (occ[r + i] = occ[r + i] || [])[c + j] = true;
      c += cs;
    }
  });
  const ncols = Math.max(0, ...occ.map(x => x.length));
  return { placed, nrows, ncols };
}

// ================================================================== Texto plano
/** Texto plano (Bloc de notas, PDF, Markdown, celdas copiadas como texto) → bloques. */
function plainBlocks(text, conv) {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\t+$/gm, '').split('\n');
  const blocks = [];
  let i = 0;
  const isBlank = (l) => !l || !l.trim();
  const LIST = /^(\s*)([-*+•◦▪‣–·]|\(?\d{1,3}[.)]|\(?[a-zA-Z][.)]|\(?[ivxIVX]{1,4}[.)])\s+(.*)$/;
  const runsOf = (s) => mdRuns(s);
  while (i < lines.length) {
    const l = lines[i];
    if (isBlank(l)) { i++; continue; }
    // $$ … $$ en bloque
    if (/^\s*(\$\$|\\\[)\s*$/.test(l) || /^\s*\$\$.+\$\$\s*$/.test(l)) {
      let src = l.trim();
      if (!/\$\$.+\$\$|\\\].*$/.test(src) || src === '$$' || src === '\\[') {
        const close = src === '\\[' ? '\\]' : '$$';
        const buf = [];
        i++;
        while (i < lines.length && lines[i].trim() !== close) buf.push(lines[i++]);
        i++;
        src = buf.join('\n').trim();
      } else { src = src.replace(/^\$\$|\$\$$/g, '').trim(); i++; }
      conv.stats.equations++;
      blocks.push({ type: 'math', latex: src, lines: [src] });
      continue;
    }
    // Títulos Markdown
    const hm = l.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (hm) { blocks.push({ type: 'heading', level: hm[1].length, runs: runsOf(hm[2]) }); i++; continue; }
    // Bloque de código ```
    if (/^\s*```/.test(l)) {
      const buf = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      blocks.push({ type: 'code', text: buf.join('\n') });
      continue;
    }
    // Tablas: separadas por tabulaciones (Excel, Hojas de cálculo) o con barras (Markdown)
    if (l.includes('\t') || /^\s*\|.*\|\s*$/.test(l)) {
      const buf = [];
      while (i < lines.length && !isBlank(lines[i]) && (lines[i].includes('\t') || /^\s*\|.*\|\s*$/.test(lines[i]))) buf.push(lines[i++]);
      const pipe = buf.every(x => /^\s*\|.*\|\s*$/.test(x));
      let rows = buf.map(x => pipe ? x.trim().replace(/^\||\|$/g, '').split('|') : x.split('\t'));
      let header = 0;
      if (pipe) {
        const sepIdx = rows.findIndex(r => r.every(c => /^\s*:?-{2,}:?\s*$/.test(c)));
        if (sepIdx > 0) { rows.splice(sepIdx, 1); header = sepIdx; }
      }
      if (rows.length >= 2 || (rows.length === 1 && rows[0].length >= 3)) {
        conv.stats.tables++;
        conv.tableCount++;
        const width = Math.max(...rows.map(r => r.length));
        const model = rows.map(r => ({ cells: Array.from({ length: width }, (_, k) => {
          const t = (r[k] || '').trim();
          const latex = conv.inline(mdRuns(t), { table: true });
          return { latex, latexPar: latex };
        }) }));
        blocks.push({ type: 'table', rows: model, headerRows: header || (conv.o.tableHeader && rows.length > 1 ? 1 : 0), n: conv.tableCount });
        continue;
      }
      i -= buf.length;
    }
    // Listas
    if (LIST.test(l)) {
      const items = [];
      const indents = [];
      while (i < lines.length && !isBlank(lines[i])) {
        const m = lines[i].match(LIST);
        if (m) {
          const ind = m[1].replace(/\t/g, '    ').length;
          if (!indents.includes(ind)) { indents.push(ind); indents.sort((a, b) => a - b); }
          const info = /^[-*+•◦▪‣–·]$/.test(m[2]) ? { ordered: false, style: '', start: 1 } : markerInfo(m[2]);
          items.push({ level: ind, ordered: info.ordered, style: info.style, start: info.start, blocks: [{ type: 'para', runs: runsOf(m[3]), meta: {} }] });
        } else if (items.length) {
          const last = items[items.length - 1].blocks[0];
          last.runs.push({ t: 'text', text: ' ', st: {} }, ...runsOf(lines[i].trim()));
        }
        i++;
      }
      for (const it of items) it.level = indents.indexOf(it.level) + 1;
      const lists = nestByLevel(items);
      blocks.push(...lists);
      conv.stats.lists += lists.length;
      continue;
    }
    // Párrafo: líneas seguidas se unen (los PDF cortan las líneas a mitad de oración)
    const buf = [];
    while (i < lines.length && !isBlank(lines[i]) && !LIST.test(lines[i]) && !/^#{1,6}\s/.test(lines[i]) && !lines[i].includes('\t') && !/^\s*```/.test(lines[i])) buf.push(lines[i++].trim());
    if (!buf.length) { blocks.push({ type: 'para', runs: runsOf(lines[i].trim()), meta: {} }); i++; continue; }
    let joined = '';
    for (const b of buf) {
      if (!joined) joined = b;
      else if (/[a-záéíóúñ]-$/i.test(joined) && /^[a-záéíóúñ]/.test(b)) joined = joined.slice(0, -1) + b; // guion de corte
      else joined += ' ' + b;
    }
    blocks.push({ type: 'para', runs: runsOf(joined), meta: {} });
  }
  return blocks;
}

/** Markdown mínimo en una línea: **negrita**, *cursiva*, `código`, [texto](url). */
function mdRuns(s) {
  const runs = [];
  const re = /(\*\*|__)(?=\S)([\s\S]+?)(?<=\S)\1|(?<![\w*])\*(?=[^\s*])([^*\n]+?)(?<=\S)\*(?![\w*])|(?<![\w])_(?=\S)([^_\n]+?)(?<=\S)_(?![\w])|`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g;
  let last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > last) runs.push({ t: 'text', text: s.slice(last, m.index), st: {} });
    if (m[2] !== undefined) runs.push({ t: 'text', text: m[2], st: { b: true } });
    else if (m[3] !== undefined) runs.push({ t: 'text', text: m[3], st: { i: true } });
    else if (m[4] !== undefined) runs.push({ t: 'text', text: m[4], st: { i: true } });
    else if (m[5] !== undefined) runs.push({ t: 'text', text: m[5], st: { code: true } });
    else if (m[6] !== undefined) runs.push({ t: 'text', text: m[6], st: { href: m[7] } });
    last = m.index + m[0].length;
  }
  if (last < s.length) runs.push({ t: 'text', text: s.slice(last), st: {} });
  return runs;
}

// ================================================================== API
/**
 * Convierte lo pegado. input: { html?, text?, root? } (root: un elemento DOM ya analizado).
 * Devuelve { latex, packages: [{name, options}], warnings, images, stats, source }.
 */
export function convert(input, options = {}) {
  const conv = new Converter(options);
  let blocks = [];
  let source = 'text';
  if (input.root || input.html) {
    let root = input.root;
    if (!root) {
      source = detectSource(input.html);
      root = parseClipboardHtml(input.html).body;
    } else source = input.source || 'html';
    conv.findFootnotes(root);
    blocks = conv.collect(root, {});
    // Word con la opción «Copiar MathML»: el texto plano trae <mml:math>
    if (!blocks.length && input.text && /<(mml:)?math[\s>]/.test(input.text)) {
      blocks = parseMathmlString(input.text).map(m => { const r = mathmlToLatex(m); conv.stats.equations++; return { type: 'math', latex: r.latex, lines: [r.latex] }; });
    }
  } else if (input.text) {
    if (/^\s*<(mml:)?math[\s>]/.test(input.text)) {
      source = 'web';
      blocks = parseMathmlString(input.text).map(m => { const r = mathmlToLatex(m); conv.stats.equations++; return { type: 'math', latex: r.latex, lines: [r.latex] }; });
      use(conv.pk, 'amsmath');
    } else blocks = plainBlocks(input.text, conv);
  }
  let latex = conv.emit(blocks);
  latex = latex.replace(/\n{3,}/g, '\n\n').trim();
  if (conv.skippedToc) conv.warn('Se omitió el índice de Word: en LaTeX se genera solo con \\tableofcontents.');
  if (conv.mathFailed) conv.warn(`${conv.mathFailed === 1 ? 'Una ecuación no se pudo' : conv.mathFailed + ' ecuaciones no se pudieron'} convertir: quedó marcada con un comentario «% (ecuación no reconocida)».`);
  if (/\\(sum|int|frac)/.test(latex)) use(conv.pk, 'amsmath');
  if (needsAmssymb(latex)) use(conv.pk, 'amssymb');
  return { latex, packages: packageList(conv.pk), warnings: conv.warnings, images: conv.images, stats: conv.stats, source };
}

/** Paquetes registrados (Map nombre → opciones) en el orden en que conviene cargarlos. */
export function packageList(pk) {
  const order = ['amsmath', 'amssymb', 'graphicx', 'float', 'array', 'booktabs', 'multirow', 'tabularx', 'enumitem', 'ulem', 'hyperref'];
  const rank = (n) => { const i = order.indexOf(n); return i < 0 ? order.length - 1.5 : i; }; // hyperref, siempre al final
  return [...pk.entries()].map(([name, options]) => ({ name, options })).sort((a, b) => rank(a.name) - rank(b.name));
}

/** \usepackage para una lista de paquetes (los opcionales primero). */
export function usepackageLines(packages) {
  const plain = packages.filter(p => !p.options).map(p => p.name);
  const lines = packages.filter(p => p.options).map(p => `\\usepackage[${p.options}]{${p.name}}`);
  if (plain.length) lines.unshift(`\\usepackage{${plain.join(', ')}}`);
  return lines;
}

/** Paquetes cargados en el texto de un proyecto (\usepackage y \RequirePackage). */
export function loadedPackages(texts) {
  const set = new Set();
  const re = /\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g;
  for (const t of texts) {
    const clean = t.replace(/(^|[^\\])%.*$/gm, '$1');
    let m;
    while ((m = re.exec(clean))) for (const n of m[1].split(',')) if (n.trim()) set.add(n.trim());
    if (/\\documentclass[^\n]*\{(beamer|memoir)\}/.test(clean)) { set.add('graphicx'); set.add('hyperref'); }
  }
  if (set.has('mathtools')) set.add('amsmath');
  if (set.has('tcolorbox') || set.has('tikz') || set.has('pgfplots')) set.add('graphicx');
  return set;
}
