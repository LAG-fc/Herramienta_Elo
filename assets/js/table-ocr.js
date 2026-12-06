// =========================================================================
//  table-ocr.js — imagen de una tabla → filas y celdas (para LaTeX).
//
//  1. La imagen se agranda si es chica y se pasa a escala de grises.
//  2. Se detectan las líneas de la grilla (horizontales y verticales) y se
//     borran de la copia que se envía al OCR (confunden al reconocedor).
//  3. Tesseract (WebAssembly, corre en el navegador, sin servidor ni
//     límites) reconoce las palabras con su posición.
//  4. Con grilla: las celdas salen de las líneas (incluidas las combinadas,
//     donde falta una línea). Sin grilla: filas y columnas se deducen de la
//     posición de las palabras.
//  Los archivos de Tesseract están en vendor/tesseract (copias locales).
// =========================================================================
/* global Tesseract */

const BASE = new URL('../../vendor/tesseract/', import.meta.url).href;
let workerPromise = null;
let progressCb = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('No se pudo cargar el motor de OCR.'));
    document.head.append(s);
  });
}

const simdSupported = () => {
  try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); }
  catch (e) { return false; }
};

/** Crea (una sola vez) el trabajador de Tesseract con el modelo en castellano. */
function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      if (typeof Tesseract === 'undefined') await loadScript(BASE + 'tesseract.min.js');
      const worker = await Tesseract.createWorker('spa', 1, {
        workerPath: BASE + 'worker.min.js',
        corePath: BASE + 'core/' + (simdSupported() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'),
        langPath: BASE + 'lang',
        cacheMethod: 'none', // nada en IndexedDB: el navegador ya guarda los archivos en su caché HTTP
        gzip: true,
        logger: (m) => { if (progressCb) progressCb(m); },
      });
      await worker.setParameters({ preserve_interword_spaces: '1', user_defined_dpi: '300' });
      return worker;
    })().catch((err) => { workerPromise = null; throw err; });
  }
  return workerPromise;
}

/** Libera la memoria del OCR (se vuelve a crear si hace falta). */
export async function terminateOcr() {
  if (!workerPromise) return;
  const p = workerPromise;
  workerPromise = null;
  try { (await p).terminate(); } catch (e) { /* ya cerrado */ }
}

// ================================================================== Imagen
async function decode(blob) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(blob); } catch (e) { /* se intenta con <img> */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

function prepare(img, target = 1800, maxScale = 3) {
  const w0 = img.width || img.naturalWidth, h0 = img.height || img.naturalHeight;
  if (!w0 || !h0) throw new Error('La imagen está vacía.');
  let scale = w0 < target ? Math.min(maxScale, target / w0) : 1;
  if (w0 * scale > 3600) scale = 3600 / w0;
  const maxPx = 9e6;
  if (w0 * h0 * scale * scale > maxPx) scale = Math.sqrt(maxPx / (w0 * h0));
  const w = Math.max(1, Math.round(w0 * scale)), h = Math.max(1, Math.round(h0 * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h); // fondo blanco (PNG con transparencia)
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const gray = new Uint8ClampedArray(w * h);
  let sum = 0;
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) { gray[i] = (data[j] * 299 + data[j + 1] * 587 + data[j + 2] * 114) / 1000; sum += gray[i]; }
  // Fondo oscuro (modo noche): se invierte
  if (sum / gray.length < 110) for (let i = 0; i < gray.length; i++) gray[i] = 255 - gray[i];
  // El OCR recibe la versión en grises (y ya invertida si el fondo era oscuro)
  const out = ctx.createImageData(w, h);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) { out.data[j] = out.data[j + 1] = out.data[j + 2] = gray[i]; out.data[j + 3] = 255; }
  ctx.putImageData(out, 0, 0);
  return { canvas, ctx, gray, w, h, scale, w0, h0 };
}

/** Umbral adaptativo (media local): 1 = tinta. */
function darkMask(gray, w, h) {
  const r = Math.max(8, Math.round(Math.min(w, h) / 50));
  const iw = w + 1;
  const integ = new Uint32Array(iw * (h + 1));
  for (let y = 1; y <= h; y++) {
    let row = 0;
    for (let x = 1; x <= w; x++) {
      row += gray[(y - 1) * w + (x - 1)];
      integ[y * iw + x] = integ[(y - 1) * iw + x] + row;
    }
  }
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const s = integ[y1 * iw + x1] - integ[y0 * iw + x1] - integ[y1 * iw + x0] + integ[y0 * iw + x0];
      const mean = s / ((x1 - x0) * (y1 - y0));
      const g = gray[y * w + x];
      mask[y * w + x] = (g < mean - 12 && g < 215) || g < 90 ? 1 : 0;
    }
  }
  return mask;
}

// ================================================================== Líneas
/** Segmentos largos de tinta (horizontales si horiz, si no verticales), agrupados en líneas. */
function findLines(mask, w, h, horiz, minLen, maxThick) {
  const len = horiz ? w : h, other = horiz ? h : w;
  const at = horiz ? (a, b) => mask[b * w + a] : (a, b) => mask[a * w + b];
  const segs = [];
  for (let b = 0; b < other; b++) {
    let a = 0;
    while (a < len) {
      if (!at(a, b)) { a++; continue; }
      const start = a;
      let last = a;
      while (a < len && (at(a, b) || a - last <= 3)) { if (at(a, b)) last = a; a++; }
      if (last - start + 1 >= minLen) segs.push({ p: b, a0: start, a1: last });
    }
  }
  // Agrupar segmentos de filas (o columnas) contiguas
  const lines = [];
  const open = [];
  for (const s of segs) {
    let hit = null;
    for (const l of open) {
      if (s.p - l.p1 > 1) continue;
      const ov = Math.min(l.a1, s.a1) - Math.max(l.a0, s.a0);
      if (ov > 0.5 * Math.min(l.a1 - l.a0, s.a1 - s.a0)) { hit = l; break; }
    }
    if (hit) { hit.p1 = s.p; hit.a0 = Math.min(hit.a0, s.a0); hit.a1 = Math.max(hit.a1, s.a1); }
    else { const l = { p0: s.p, p1: s.p, a0: s.a0, a1: s.a1 }; lines.push(l); open.push(l); }
    for (let i = open.length - 1; i >= 0; i--) if (s.p - open[i].p1 > 1) open.splice(i, 1);
  }
  return lines.filter(l => l.p1 - l.p0 + 1 <= maxThick).map(l => ({ pos: (l.p0 + l.p1) / 2, t0: l.p0, t1: l.p1, a0: l.a0, a1: l.a1 }));
}

/** Une líneas paralelas casi en la misma posición. */
function clusterLines(lines, tol) {
  const sorted = [...lines].sort((a, b) => a.pos - b.pos);
  const out = [];
  for (const l of sorted) {
    const last = out[out.length - 1];
    if (last && l.pos - last.pos <= tol) {
      last.members.push(l);
      last.pos = last.members.reduce((s, m) => s + m.pos, 0) / last.members.length;
      last.a0 = Math.min(last.a0, l.a0); last.a1 = Math.max(last.a1, l.a1);
      last.t0 = Math.min(last.t0, l.t0); last.t1 = Math.max(last.t1, l.t1);
    } else out.push({ ...l, members: [l] });
  }
  return out;
}

/** Fracción del tramo [a0, a1] cubierta por segmentos de línea detectados en la posición pos. */
function coverage(lines, pos, a0, a1, tol) {
  if (a1 <= a0) return 1;
  const iv = lines.filter(l => Math.abs(l.pos - pos) <= tol).map(l => [Math.max(a0, l.a0), Math.min(a1, l.a1)]).filter(([x, y]) => y > x).sort((p, q) => p[0] - q[0]);
  let covered = 0, end = a0;
  for (const [x, y] of iv) { if (y <= end) continue; covered += y - Math.max(x, end); end = y; }
  return covered / (a1 - a0);
}

// ================================================================== OCR
function parseTsv(tsv) {
  const words = [];
  for (const line of String(tsv || '').split('\n')) {
    const f = line.split('\t');
    if (f.length < 12 || f[0] !== '5') continue;
    const text = f.slice(11).join('\t').trim();
    const conf = parseFloat(f[10]);
    if (!text || conf < 0) continue;
    const x0 = +f[6], y0 = +f[7], x1 = x0 + +f[8], y1 = y0 + +f[9];
    // Restos de líneas que el OCR leyó como caracteres
    if (/^[|_\-—–=~.:;,'"`!¦]+$/.test(text) && (conf < 70 || /^[|¦_]+$/.test(text))) continue;
    words.push({ text: text.replace(/^[|¦]+|[|¦]+$/g, '') || text, conf, x0, y0, x1, y1, xc: (x0 + x1) / 2, yc: (y0 + y1) / 2, block: +f[2], par: +f[3], line: +f[4] });
  }
  return words.filter(w => w.text);
}

const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

/** Palabras → líneas de texto (por superposición vertical). */
function groupLines(words) {
  const rows = [];
  for (const w of [...words].sort((a, b) => a.yc - b.yc)) {
    let best = null;
    for (let i = rows.length - 1; i >= Math.max(0, rows.length - 3); i--) {
      const r = rows[i];
      const ov = Math.min(r.y1, w.y1) - Math.max(r.y0, w.y0);
      if (ov >= 0.4 * Math.min(r.y1 - r.y0, w.y1 - w.y0)) { best = r; break; }
    }
    if (best) { best.words.push(w); best.y0 = Math.min(best.y0, w.y0); best.y1 = Math.max(best.y1, w.y1); }
    else rows.push({ y0: w.y0, y1: w.y1, words: [w] });
  }
  for (const r of rows) r.words.sort((a, b) => a.x0 - b.x0);
  return rows.sort((a, b) => a.y0 - b.y0);
}

/** Texto de una celda: líneas de arriba abajo, palabras de izquierda a derecha. */
function cellText(words) {
  if (!words.length) return { text: '', conf: 100 };
  const lines = groupLines(words);
  let text = '';
  for (const l of lines) {
    const t = l.words.map(w => w.text).join(' ');
    if (!text) text = t;
    else if (/[a-záéíóúñ]-$/i.test(text) && /^[a-záéíóúñ]/.test(t)) text = text.slice(0, -1) + t;
    else text += ' ' + t;
  }
  return { text: fixNumeric(text.trim()), conf: Math.min(...words.map(w => w.conf)) };
}

/** En celdas numéricas, letras que el OCR confunde con dígitos. */
function fixNumeric(t) {
  if (/^[\dOoIl|.,\s%+\-−±()]+$/.test(t) && /\d/.test(t) && (t.match(/\d/g) || []).length >= (t.match(/[OoIl|]/g) || []).length) {
    return t.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1');
  }
  return t;
}

function alignIn(words, x0, x1) {
  if (!words.length) return '';
  const tx0 = Math.min(...words.map(w => w.x0)), tx1 = Math.max(...words.map(w => w.x1));
  const left = tx0 - x0, right = x1 - tx1, wd = x1 - x0;
  if (Math.abs(left - right) < 0.12 * wd) return 'c';
  return left < right ? 'l' : 'r';
}

// ================================================================== Estructura
function gridStructure(words, xs, ys, H, V, band, tol) {
  const R = ys.length - 1, C = xs.length - 1;
  // ¿Falta la línea entre dos celdas vecinas? → están combinadas
  const right = [], down = [];
  for (let r = 0; r < R; r++) {
    right[r] = []; down[r] = [];
    for (let c = 0; c < C; c++) {
      const yA = ys[r].pos + band * 2, yB = ys[r + 1].pos - band * 2;
      const xA = xs[c].pos + band * 2, xB = xs[c + 1].pos - band * 2;
      right[r][c] = c < C - 1 && !xs[c + 1].virtual && coverage(V, xs[c + 1].pos, yA, yB, tol * 2) < 0.6;
      down[r][c] = r < R - 1 && !ys[r + 1].virtual && coverage(H, ys[r + 1].pos, xA, xB, tol * 2) < 0.6;
    }
  }
  // Rectángulos de celdas combinadas
  const owner = Array.from({ length: R }, () => Array(C).fill(null));
  const cells = [];
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      if (owner[r][c]) continue;
      let cs = 1, rs = 1;
      while (c + cs < C && right[r][c + cs - 1] && !owner[r][c + cs]) cs++;
      let ok = true;
      while (ok && r + rs < R) {
        for (let k = 0; k < cs; k++) if (!down[r + rs - 1][c + k] || owner[r + rs][c + k]) { ok = false; break; }
        if (ok) rs++;
      }
      const cell = { r, c, cs, rs, x0: xs[c].pos, x1: xs[c + cs].pos, y0: ys[r].pos, y1: ys[r + rs].pos, words: [] };
      for (let i = 0; i < rs; i++) for (let k = 0; k < cs; k++) owner[r + i][c + k] = cell;
      cells.push(cell);
    }
  }
  const outside = [];
  for (const wd of words) {
    let cell = cells.find(ce => wd.xc >= ce.x0 && wd.xc <= ce.x1 && wd.yc >= ce.y0 && wd.yc <= ce.y1);
    if (!cell) {
      if (wd.yc < ys[0].pos - band || wd.yc > ys[R].pos + band) { outside.push(wd); continue; }
      let best = Infinity;
      for (const ce of cells) {
        const d = Math.hypot(Math.max(ce.x0 - wd.xc, 0, wd.xc - ce.x1), Math.max(ce.y0 - wd.yc, 0, wd.yc - ce.y1));
        if (d < best) { best = d; cell = ce; }
      }
    }
    if (cell) cell.words.push(wd);
  }
  const rows = [];
  for (let r = 0; r < R; r++) {
    rows.push({ cells: cells.filter(ce => ce.r === r).sort((a, b) => a.c - b.c).map(ce => {
      const { text, conf } = cellText(ce.words);
      return { text, conf, colspan: ce.cs, rowspan: ce.rs, align: alignIn(ce.words, ce.x0, ce.x1), _box: [ce.x0, ce.y0, ce.x1, ce.y1], _lines: groupLines(ce.words).length || 1 };
    }) });
  }
  return { rows, outside, headerRows: R > 1 ? 1 : 0 };
}

function textStructure(words, hLines, wordH) {
  let rows = groupLines(words);
  // Líneas horizontales entre casi todas las filas: cada franja es una fila (celdas de varias líneas)
  const ys = hLines.map(l => l.pos).sort((a, b) => a - b);
  if (ys.length >= 3 && ys.length >= rows.length / 2 + 1) {
    const bands = [];
    for (let i = 0; i < ys.length - 1; i++) {
      const inBand = rows.filter(r => (r.y0 + r.y1) / 2 > ys[i] && (r.y0 + r.y1) / 2 < ys[i + 1]);
      if (inBand.length) bands.push({ y0: ys[i], y1: ys[i + 1], words: inBand.flatMap(r => r.words), multi: inBand.length > 1 });
    }
    const outsideRows = rows.filter(r => (r.y0 + r.y1) / 2 < ys[0] || (r.y0 + r.y1) / 2 > ys[ys.length - 1]);
    if (bands.length >= 2) rows = [...bands, ...outsideRows].sort((a, b) => a.y0 - b.y0).map(b => ({ ...b, words: [...b.words].sort((a, c) => a.x0 - c.x0) }));
  }
  const gapTol = Math.max(6, 0.85 * wordH);
  // Tramos de texto de cada fila (palabras separadas por menos de gapTol)
  for (const r of rows) {
    r.segs = [];
    const byLine = groupLines(r.words);
    for (const ln of byLine) {
      let seg = null;
      for (const wd of ln.words) {
        if (seg && wd.x0 - seg.x1 <= gapTol) { seg.words.push(wd); seg.x1 = Math.max(seg.x1, wd.x1); }
        else { seg = { x0: wd.x0, x1: wd.x1, words: [wd] }; r.segs.push(seg); }
      }
    }
  }
  // Columnas: zonas de x cubiertas por texto en (casi) todas las filas
  const minX = Math.floor(Math.min(...words.map(w => w.x0))), maxX = Math.ceil(Math.max(...words.map(w => w.x1)));
  const cov = new Uint16Array(maxX - minX + 2);
  for (const r of rows) {
    const mark = new Uint8Array(cov.length);
    for (const s of r.segs) for (let x = Math.floor(s.x0); x <= Math.ceil(s.x1); x++) mark[x - minX] = 1;
    for (let i = 0; i < cov.length; i++) cov[i] += mark[i];
  }
  const thr = rows.length >= 5 ? Math.floor(rows.length * 0.2) : 0;
  let cols = [];
  for (let i = 0; i < cov.length; i++) {
    if (cov[i] > thr) {
      const last = cols[cols.length - 1];
      if (last && i - last.x1 <= gapTol * 0.5) last.x1 = i; else cols.push({ x0: i, x1: i });
    }
  }
  cols = cols.map(c => ({ x0: c.x0 + minX, x1: c.x1 + minX }));
  if (!cols.length) cols = [{ x0: minX, x1: maxX }];
  const colOf = (x) => {
    let best = 0, bd = Infinity;
    cols.forEach((c, i) => { const d = x < c.x0 ? c.x0 - x : x > c.x1 ? x - c.x1 : 0; if (d < bd) { bd = d; best = i; } });
    return best;
  };
  const C = cols.length;
  const out = [];
  const colWords = Array.from({ length: C }, () => []);
  for (const r of rows) {
    const slots = Array.from({ length: C }, () => ({ words: [], span: 1 }));
    for (const s of r.segs) {
      const cs = s.words.map(wd => colOf(wd.xc));
      const c0 = Math.min(...cs), c1 = Math.max(...cs);
      slots[c0].words.push(...s.words);
      if (c1 > c0) slots[c0].span = Math.max(slots[c0].span, c1 - c0 + 1);
    }
    const cells = [];
    for (let c = 0; c < C;) {
      let span = slots[c].span;
      const ws = [...slots[c].words];
      for (let k = 1; k < span && c + k < C; k++) ws.push(...slots[c + k].words);
      span = Math.min(span, C - c);
      const { text, conf } = cellText(ws);
      if (span === 1) colWords[c].push(...ws);
      const pad = wordH * 0.45;
      const box = ws.length ? [Math.min(...ws.map(w => w.x0)) - pad, Math.min(...ws.map(w => w.y0)) - pad, Math.max(...ws.map(w => w.x1)) + pad, Math.max(...ws.map(w => w.y1)) + pad] : null;
      cells.push({ text, conf, colspan: span, rowspan: 1, _box: box, _lines: groupLines(ws).length || 1 });
      c += span;
    }
    out.push({ cells, y0: r.y0, y1: r.y1 });
  }
  // Alineación de cada columna: bordes izquierdos, derechos o centros parejos
  const colAlign = colWords.map(ws => {
    if (ws.length < 2) return '';
    const lefts = [], rights = [], centers = [];
    for (const g of groupLines(ws)) { const x0 = Math.min(...g.words.map(w => w.x0)), x1 = Math.max(...g.words.map(w => w.x1)); lefts.push(x0); rights.push(x1); centers.push((x0 + x1) / 2); }
    const spread = (a) => Math.max(...a) - Math.min(...a);
    const sl = spread(lefts), sr = spread(rights), sc = spread(centers);
    const m = Math.min(sl, sr, sc);
    return m === sl ? 'l' : m === sr ? 'r' : 'c';
  });
  for (const r of out) { let c = 0; for (const ce of r.cells) { if (ce.colspan === 1) ce.align = colAlign[c]; c += ce.colspan; } }
  // Encabezado: una regla horizontal entre la primera y la segunda fila
  let headerRows = out.length > 1 ? 1 : 0;
  if (out.length > 2) {
    const between = (i) => ys.some(y => y > out[i].y1 - 2 && y < out[i + 1].y0 + 2);
    if (!between(0) && between(1)) headerRows = 2;
  }
  return { rows: out.map(r => ({ cells: r.cells })), headerRows, cols };
}

/** Vuelve a leer, una por una, las celdas con poca confianza. */
async function refineCells(rows, canvas, mask, w, h, pad, scale, report) {
  const ink = (b) => {
    const x0 = Math.max(0, Math.round(b[0] + pad * 2)), x1 = Math.min(w - 1, Math.round(b[2] - pad * 2));
    const y0 = Math.max(0, Math.round(b[1] + pad * 2)), y1 = Math.min(h - 1, Math.round(b[3] - pad * 2));
    let n = 0;
    for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) n += mask[y * w + x];
    return n;
  };
  const todo = [];
  for (const r of rows) for (const ce of r.cells) {
    if (!ce._box) continue;
    if (ce.text ? ce.conf < 80 : ink(ce._box) > 6) todo.push(ce);
  }
  if (!todo.length || todo.length > 40) return;
  const worker = await getWorker();
  let done = 0;
  for (const ce of todo) {
    report('refine', done++ / todo.length);
    const [x0, y0, x1, y1] = ce._box.map(Math.round);
    const left = Math.max(0, x0), top = Math.max(0, y0);
    const width = Math.min(w, x1) - left, height = Math.min(h, y1) - top;
    if (width < 8 || height < 8) continue;
    await worker.setParameters({ tessedit_pageseg_mode: ce._lines > 1 ? '6' : '7' });
    // Se prueba la celda recortada a dos tamaños distintos y se queda la lectura más segura
    let best = null;
    for (const f of scale >= 2 ? [1, 0.6] : [1, 1.7]) {
      const m = Math.round(12 * f);
      const c = document.createElement('canvas');
      c.width = Math.round(width * f) + 2 * m; c.height = Math.round(height * f) + 2 * m;
      const cx = c.getContext('2d');
      cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height);
      cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
      cx.drawImage(canvas, left, top, width, height, m, m, c.width - 2 * m, c.height - 2 * m);
      const res = await worker.recognize(c, {}, { text: false, tsv: true });
      const ws = parseTsv(res.data.tsv);
      if (!ws.length) continue;
      const got = cellText(ws);
      if (got.text && (!best || got.conf > best.conf)) best = got;
    }
    if (best && (!ce.text || best.conf > ce.conf + 5)) { ce.text = best.text; ce.conf = best.conf; }
  }
}

// ================================================================== API
/**
 * Reconoce una tabla en una imagen (Blob/File).
 * onProgress({stage, progress}) — stage: 'load' | 'lines' | 'engine' | 'ocr' | 'refine' | 'build'.
 * Opciones de ajuste (los valores por defecto son los que mejor resultado dieron en las pruebas):
 * psm (modo de página de Tesseract), target/maxScale (ampliación de imágenes chicas), binarize.
 * Devuelve { rows: [{cells: [{text, conf, colspan, rowspan, align}]}], headerRows, mode, words, caption, overlay }.
 */
export async function recognizeTable(blob, { onProgress, psm = '11', target = 1800, maxScale = 3, binarize = false } = {}) {
  const report = (stage, progress = 0) => onProgress && onProgress({ stage, progress });
  report('load', 0);
  const img = await decode(blob);
  const { canvas, ctx, gray, w, h, scale, w0, h0 } = prepare(img, target, maxScale);
  if (img.close) img.close();
  report('lines', 0);
  const mask = darkMask(gray, w, h);
  const maxThick = Math.max(8, Math.round(3.5 * scale) + 4);
  let H = findLines(mask, w, h, true, Math.max(40, Math.round(0.035 * w)), maxThick);
  let V = findLines(mask, w, h, false, Math.max(24, Math.round(0.02 * h)), maxThick);
  const tol = Math.max(4, Math.round(2.5 * scale));
  // Verticales válidas: largas o que unen dos líneas horizontales
  // (un trazo de letra no llega exactamente hasta los bordes de la celda)
  const near = Math.max(3, Math.round(scale * 1.2) + 1);
  const touches = (v, y) => H.some(l => y >= l.t0 - near && y <= l.t1 + near && v.pos >= l.a0 - tol && v.pos <= l.a1 + tol);
  V = V.filter(v => v.a1 - v.a0 >= 0.35 * h || (touches(v, v.a0) && touches(v, v.a1)));
  if (V.length >= 1) {
    const crosses = (l) => V.some(v => v.pos >= l.a0 - tol && v.pos <= l.a1 + tol && l.pos >= v.a0 - tol && l.pos <= v.a1 + tol);
    const tableW = Math.max(...V.map(v => v.pos)) - Math.min(...V.map(v => v.pos));
    H = H.filter(l => crosses(l) || l.a1 - l.a0 >= 0.5 * tableW);
  } else {
    const maxLen = Math.max(0, ...H.map(l => l.a1 - l.a0));
    H = H.filter(l => l.a1 - l.a0 >= 0.6 * maxLen);
  }
  const Hc = clusterLines(H, tol * 2), Vc = clusterLines(V, tol * 2);

  // Copia para el OCR, sin las líneas de la tabla
  const pad = Math.max(2, Math.round(scale * 1.5));
  ctx.fillStyle = '#fff';
  for (const l of H) ctx.fillRect(l.a0 - pad, l.t0 - pad, l.a1 - l.a0 + 2 * pad, l.t1 - l.t0 + 2 * pad);
  for (const l of V) ctx.fillRect(l.t0 - pad, l.a0 - pad, l.t1 - l.t0 + 2 * pad, l.a1 - l.a0 + 2 * pad);
  if (binarize) {
    const id = ctx.getImageData(0, 0, w, h);
    for (let i = 0, j = 0; i < mask.length; i++, j += 4) {
      if (id.data[j] === 255 && id.data[j + 1] === 255 && id.data[j + 2] === 255) continue; // zona borrada
      const v = mask[i] ? 0 : 255;
      id.data[j] = id.data[j + 1] = id.data[j + 2] = v;
    }
    ctx.putImageData(id, 0, 0);
  }

  report('ocr', 0);
  progressCb = (m) => {
    if (m.status === 'recognizing text') report('ocr', m.progress || 0);
    else if (/loading|initializ/.test(m.status || '')) report('engine', m.progress || 0);
  };
  let words;
  try {
    const worker = await getWorker();
    await worker.setParameters({ tessedit_pageseg_mode: String(psm) });
    const res = await worker.recognize(canvas, {}, { text: false, tsv: true });
    words = parseTsv(res.data.tsv);
  } finally { progressCb = null; }
  report('build', 0);
  if (!words.length) return { rows: [], headerRows: 0, mode: 'empty', words: 0, caption: '', overlay: null, width: w0, height: h0 };
  const wordH = median(words.map(wd => wd.y1 - wd.y0));

  let result;
  let xs = Vc.map(v => ({ pos: v.pos })), ys = Hc.map(l => ({ pos: l.pos }));
  if (xs.length >= 2 && ys.length >= 2) {
    // Bordes que faltan (tablas sin borde exterior): se agregan donde hay texto afuera
    const top = ys[0].pos, bottom = ys[ys.length - 1].pos;
    const inside = words.filter(wd => wd.yc > top - wordH && wd.yc < bottom + wordH);
    const minX = Math.min(...inside.map(wd => wd.x0)), maxX = Math.max(...inside.map(wd => wd.x1));
    if (minX < xs[0].pos - tol) xs.unshift({ pos: minX - tol, virtual: true });
    if (maxX > xs[xs.length - 1].pos + tol) xs.push({ pos: maxX + tol, virtual: true });
    const vTop = Math.min(...V.map(v => v.a0)), vBottom = Math.max(...V.map(v => v.a1));
    const above = words.filter(wd => wd.yc < top - tol && wd.yc > vTop - tol);
    const below = words.filter(wd => wd.yc > bottom + tol && wd.yc < vBottom + tol);
    if (above.length) ys.unshift({ pos: Math.min(...above.map(wd => wd.y0)) - tol, virtual: true });
    if (below.length) ys.push({ pos: Math.max(...below.map(wd => wd.y1)) + tol, virtual: true });
    result = gridStructure(words, xs, ys, H, V, Math.max(2, Math.round(scale * 1.5)), tol);
    result.mode = 'grid';
  } else {
    result = textStructure(words, Hc, wordH);
    result.mode = 'text';
    xs = (result.cols || []).flatMap((c, i, a) => i ? [{ pos: (a[i - 1].x1 + c.x0) / 2 }] : []);
    ys = [];
  }
  // Segunda pasada: las celdas dudosas (o vacías con tinta) se leen solas, como una línea de texto
  try { await refineCells(result.rows, canvas, mask, w, h, pad, scale, report); } catch (e) { /* se queda con la primera lectura */ }
  for (const r of result.rows) for (const ce of r.cells) { delete ce._box; delete ce._lines; }
  // Texto fuera de la tabla: si parece un título («Tabla 3: …») se usa como título
  let caption = '';
  if (result.outside?.length) {
    const t = groupLines(result.outside).map(l => l.words.map(wd => wd.text).join(' ')).join(' ');
    if (/^\s*(tabla|table|cuadro)\s*\d+/i.test(t)) caption = t.replace(/^\s*(tabla|table|cuadro)\s*\d+(\.\d+)?\s*[.:\-–—]?\s*/i, '');
  }
  // Una primera fila que es solo «Tabla N: …» ocupando todo el ancho también es el título
  const first = result.rows[0];
  if (!caption && first && first.cells.length === 1 && result.rows.length > 2 && /^\s*(tabla|table|cuadro)\s*\d+/i.test(first.cells[0].text)) {
    caption = first.cells[0].text.replace(/^\s*(tabla|table|cuadro)\s*\d+(\.\d+)?\s*[.:\-–—]?\s*/i, '');
    result.rows.shift();
  }
  return {
    rows: result.rows,
    headerRows: result.headerRows,
    mode: result.mode,
    words: words.length,
    caption,
    width: w0, height: h0,
    overlay: { xs: xs.map(x => x.pos / scale), ys: ys.map(y => y.pos / scale), w: w / scale, h: h / scale },
  };
}
