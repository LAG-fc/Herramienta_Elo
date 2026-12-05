// =========================================================================
//  latex-tools.js — análisis liviano del código LaTeX del proyecto:
//  esquema (secciones), etiquetas, claves bibliográficas, archivos
//  incluidos y conteo de palabras (aproximación tipo texcount).
// =========================================================================

export const TEXT_EXTENSIONS = new Set([
  'tex', 'ltx', 'bib', 'sty', 'cls', 'bst', 'bbx', 'cbx', 'lbx', 'dtx', 'ins', 'cfg', 'def', 'clo', 'ldf', 'ist',
  'txt', 'md', 'csv', 'dat', 'tsv', 'json', 'xml', 'yaml', 'yml', 'tikz', 'pgf', 'gnuplot', 'gp', 'plt',
  'py', 'm', 'c', 'h', 'cpp', 'hpp', 'f', 'f90', 'js', 'ts', 'java', 'jl', 'r', 'lua', 'sh', 'bat', 'log'
]);
export const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg', 'pdf', 'eps']);

export const ext = (p) => (p.match(/\.([^./]+)$/) || [, ''])[1].toLowerCase();
export const basename = (p) => p.replace(/\/$/, '').split('/').pop();
export const dirname = (p) => { const i = p.replace(/\/$/, '').lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); };
export const isTextPath = (p) => TEXT_EXTENSIONS.has(ext(p));

/** Ace mode por extensión */
export function modeFor(path) {
  const e = ext(path);
  if (e === 'bib') return 'ace/mode/bibtex';
  if (['tex', 'ltx', 'sty', 'cls', 'dtx', 'ins', 'def', 'clo', 'ldf', 'cfg', 'tikz', 'pgf', 'bbx', 'cbx', 'lbx'].includes(e)) return 'ace/mode/latex';
  if (e === 'py') return 'ace/mode/python';
  return 'ace/mode/text';
}

/** Quita comentarios % (respetando \%) conservando la cantidad de líneas */
export function stripComments(src) {
  return src.replace(/(^|[^\\])((?:\\\\)*)%.*$/gm, '$1$2');
}

/** Lee un argumento entre llaves desde la posición i (donde src[i] === '{'). */
export function readGroup(src, i) {
  if (src[i] !== '{') return null;
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (c === '\\') { j++; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return { text: src.slice(i + 1, j), end: j + 1 }; }
  }
  return null;
}

function lineAt(src, idx) {
  let n = 1;
  for (let i = 0; i < idx; i++) if (src.charCodeAt(i) === 10) n++;
  return n;
}

/** Resuelve el nombre de un \input/\include a una ruta del proyecto */
export function resolveTex(name, files) {
  name = name.trim().replace(/^\.\//, '');
  const cands = [name, name + '.tex'];
  for (const c of cands) if (files.has(c)) return c;
  return null;
}

const INCLUDE_RE = /\\(input|include|subfile|subfileinclude)\s*\{([^}]+)\}/g;

/**
 * Recorre los archivos .tex en orden de inclusión a partir del principal.
 * cb(path, text) se llama para cada archivo (texto sin comentarios).
 */
export function walkDocument(files, main, cb, { stripped = true } = {}) {
  const visited = new Set();
  const visit = (path, depth) => {
    if (!path || visited.has(path) || depth > 30) return;
    const f = files.get(path);
    if (!f || f.kind !== 'text') return;
    visited.add(path);
    const text = stripped ? stripComments(f.content) : f.content;
    const includes = [];
    INCLUDE_RE.lastIndex = 0;
    let m;
    while ((m = INCLUDE_RE.exec(text))) includes.push({ index: m.index, path: resolveTex(m[2], files) });
    cb(path, text, includes);
    for (const inc of includes) visit(inc.path, depth + 1);
  };
  visit(main, 0);
  return visited;
}

// ------------------------------------------------------------------ Esquema
const SECTION_LEVELS = { part: -1, chapter: 0, section: 1, subsection: 2, subsubsection: 3, paragraph: 4 };
const SECTION_RE = /\\(part|chapter|section|subsection|subsubsection|paragraph)(\*?)\s*(?:\[[^\]]*\])?\s*\{/g;

export function cleanTitle(t) {
  return t
    .replace(/\\(?:label|index|footnote)\{[^}]*\}/g, '')
    .replace(/\\(?:textbf|textit|emph|texttt|textsc|textsf|mbox|text|mathrm|underline)\{([^}]*)\}/g, '$1')
    .replace(/~/g, ' ')
    .replace(/\\[,;:! ]/g, ' ')
    .replace(/\\([%&#_$])/g, '$1')
    .replace(/\\[a-zA-Z]+\*?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Esquema del documento en orden: [{file, line, level, title, star}] */
export function buildOutline(files, main) {
  const items = [];
  // Orden de lectura respetando la posición de cada \input dentro del archivo
  const visited = new Set();
  const visit = (path, depth) => {
    if (!path || visited.has(path) || depth > 30) return;
    const f = files.get(path);
    if (!f || f.kind !== 'text') return;
    visited.add(path);
    const text = stripComments(f.content);
    const events = [];
    SECTION_RE.lastIndex = 0;
    let m;
    while ((m = SECTION_RE.exec(text))) {
      const g = readGroup(text, SECTION_RE.lastIndex - 1);
      if (!g) continue;
      events.push({ index: m.index, type: 'sec', level: SECTION_LEVELS[m[1]], cmd: m[1], star: !!m[2], title: cleanTitle(g.text) });
    }
    INCLUDE_RE.lastIndex = 0;
    while ((m = INCLUDE_RE.exec(text))) events.push({ index: m.index, type: 'inc', path: resolveTex(m[2], files) });
    events.sort((a, b) => a.index - b.index);
    for (const ev of events) {
      if (ev.type === 'sec') items.push({ file: path, line: lineAt(text, ev.index), level: ev.level, cmd: ev.cmd, title: ev.title || '(sin título)', star: ev.star });
      else visit(ev.path, depth + 1);
    }
  };
  visit(main, 0);
  // Archivos .tex no incluidos desde el principal (p. ej. si el principal no está definido)
  if (!items.length && !files.has(main)) {
    for (const [p, f] of files) if (f.kind === 'text' && ext(p) === 'tex') visit(p, 0);
  }
  return items;
}

// ------------------------------------------------------------------ Etiquetas y citas
export function collectLabels(files) {
  const out = [];
  for (const [path, f] of files) {
    if (f.kind !== 'text' || !['tex', 'ltx'].includes(ext(path))) continue;
    const text = stripComments(f.content);
    const re = /\\label\s*\{([^}]+)\}/g;
    let m;
    while ((m = re.exec(text))) out.push({ key: m[1].trim(), file: path, line: lineAt(text, m.index) });
    // etiquetas dentro de opciones de lstlisting: label={...}
    const re2 = /\\(?:lstinputlisting|begin\{lstlisting\})\s*\[[^\]]*label\s*=\s*\{?([^,}\]]+)\}?/g;
    while ((m = re2.exec(text))) out.push({ key: m[1].trim(), file: path, line: lineAt(text, m.index) });
  }
  return out;
}

export function collectBibEntries(files) {
  const out = [];
  for (const [path, f] of files) {
    if (f.kind !== 'text' || ext(path) !== 'bib') continue;
    const re = /@(\w+)\s*\{\s*([^,\s]+)\s*,/g;
    let m;
    while ((m = re.exec(f.content))) {
      const type = m[1].toLowerCase();
      if (['comment', 'string', 'preamble'].includes(type)) continue;
      // título aproximado para mostrar en el autocompletado
      const tail = f.content.slice(m.index, m.index + 900);
      const t = tail.match(/title\s*=\s*[{"]([^}"]+)/i);
      const a = tail.match(/author\s*=\s*[{"]([^}"]+)/i);
      const y = tail.match(/year\s*=\s*[{"]?(\d{4})/i);
      out.push({ key: m[2], type, title: t ? t[1] : '', author: a ? a[1].split(' and ')[0] : '', year: y ? y[1] : '', file: path });
    }
  }
  return out;
}

// ------------------------------------------------------------------ Conteo de palabras
const MATH_ENVS = 'equation|equation\\*|align|align\\*|alignat|alignat\\*|gather|gather\\*|multline|multline\\*|flalign|flalign\\*|eqnarray|eqnarray\\*|displaymath|math|split';
const SKIP_ENVS = 'tikzpicture|axis|lstlisting|verbatim|Verbatim|minted|comment|filecontents|filecontents\\*';
const NO_TEXT_ARGS = 'label|ref|eqref|cref|Cref|autoref|pageref|nameref|cite|citep|citet|parencite|textcite|autocite|footcite|nocite|includegraphics|input|include|subfile|url|usepackage|RequirePackage|documentclass|addbibresource|bibliography|bibliographystyle|printbibliography|lstinputlisting|graphicspath|setlength|addtolength|setcounter|addtocounter|vspace|hspace|newcommand|renewcommand|providecommand|definecolor|color|pagestyle|thispagestyle|pagenumbering|qty|SI|num|unit|si|ang|qtyrange|numrange|DeclareSIUnit|sisetup|hypersetup|crefname|Crefname|titleformat|titlespacing|fancyhead|fancyfoot|newenvironment|renewenvironment|newtcolorbox|lstset|lstdefinestyle|pgfplotsset|usetikzlibrary|tcbuselibrary|captionsetup|newif|begin|end|rule|resizebox|scalebox|rowcolor|cellcolor|multicolumn|multirow';

/**
 * Cuenta palabras del documento a partir del archivo principal.
 * Devuelve { total, perFile: [{file, words}], math: {inline, display}, headers, captions, figures, tables }
 */
export function wordCount(files, main) {
  const perFile = [];
  let inlineMath = 0, displayMath = 0, headers = 0, captions = 0, figures = 0, tables = 0;
  // Recorrido propio: solo el cuerpo (tras \begin{document}) y lo que se incluye desde ahí,
  // así el preámbulo y los archivos de configuración no suman palabras.
  const order = [];
  const visited = new Set([main]);
  const visit = (path, text, depth) => {
    order.push([path, text]);
    if (depth > 30) return;
    INCLUDE_RE.lastIndex = 0;
    const incs = [...text.matchAll(INCLUDE_RE)].map(m => resolveTex(m[2], files)).filter(Boolean);
    for (const inc of incs) {
      if (visited.has(inc)) continue;
      visited.add(inc);
      const f = files.get(inc);
      if (f && f.kind === 'text') visit(inc, stripComments(f.content), depth + 1);
    }
  };
  const mf = files.get(main);
  if (mf && mf.kind === 'text') {
    let mainBody = stripComments(mf.content);
    const b = mainBody.indexOf('\\begin{document}');
    if (b >= 0) mainBody = mainBody.slice(b + '\\begin{document}'.length);
    const e = mainBody.indexOf('\\end{document}');
    if (e >= 0) mainBody = mainBody.slice(0, e);
    visit(main, mainBody, 0);
  }
  for (const [path, text] of order) {
    let body = text;
    figures += (body.match(/\\begin\{figure\*?\}/g) || []).length;
    tables += (body.match(/\\begin\{(?:table\*?|longtable)\}/g) || []).length;
    // Entornos que no son texto
    body = body.replace(new RegExp(`\\\\begin\\{(${SKIP_ENVS})\\}[\\s\\S]*?\\\\end\\{\\1\\}`, 'g'), ' ');
    // Matemática en display
    body = body.replace(new RegExp(`\\\\begin\\{(${MATH_ENVS})\\}[\\s\\S]*?\\\\end\\{\\1\\}`, 'g'), () => { displayMath++; return ' '; });
    body = body.replace(/\\\[[\s\S]*?\\\]/g, () => { displayMath++; return ' '; });
    body = body.replace(/\$\$[\s\S]*?\$\$/g, () => { displayMath++; return ' '; });
    // Matemática en línea
    body = body.replace(/\\\([\s\S]*?\\\)/g, () => { inlineMath++; return ' '; });
    body = body.replace(/(^|[^\\])\$(?:[^$\\]|\\[\s\S])+?\$/g, (m, p) => { inlineMath++; return p + ' '; });
    // Títulos y epígrafes (se cuentan como palabras, pero también por separado)
    body.replace(/\\(?:part|chapter|section|subsection|subsubsection|paragraph)\*?\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g, (m, t) => { headers += countWords(cleanTitle(t)); return m; });
    body.replace(/\\caption\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g, (m, t) => { captions += countWords(cleanTitle(t)); return m; });
    // Comandos cuyos argumentos no son texto
    body = body.replace(new RegExp(`\\\\(?:${NO_TEXT_ARGS})\\*?(?:\\s*\\[[^\\]]*\\])*(?:\\s*\\{[^{}]*(?:\\{[^{}]*\\}[^{}]*)*\\})*`, 'g'), ' ');
    // Resto de comandos: se conserva el contenido de sus argumentos
    body = body.replace(/\\[a-zA-Z@]+\*?(\s*\[[^\]]*\])?/g, ' ').replace(/\\./g, ' ');
    body = body.replace(/[{}&~]/g, ' ');
    const words = countWords(body);
    perFile.push({ file: path, words });
  }
  const total = perFile.reduce((a, b) => a + b.words, 0);
  return { total, perFile, math: { inline: inlineMath, display: displayMath }, headers, captions, figures, tables };
}

export function countWords(s) {
  const m = s.match(/[\p{L}\p{N}]+(?:['’\-.,][\p{L}\p{N}]+)*/gu);
  return m ? m.length : 0;
}
