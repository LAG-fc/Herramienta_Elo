// =========================================================================
//  project-zip.js — formato del .zip de un proyecto AeroTeX.
//
//  El .zip contiene los archivos del proyecto con sus carpetas (en la raíz,
//  sin carpeta envolvente: se abre igual en Overleaf o TeX Live) y un índice
//  aerotex.json con:
//    · archivo principal, motor y comando para compilar en una PC,
//    · la lista de archivos con su tamaño y huella SHA-256 (para comprobar
//      que el .zip se extrae completo y sin daños),
//    · las carpetas vacías y el estado de la interfaz (pestañas abiertas).
//  Antes de subir el .zip se vuelve a abrir y se verifica archivo por archivo.
// =========================================================================
/* global JSZip */
import { ext, isTextPath } from './latex-tools.js';
import { ENGINES } from './compiler.js';

export const MANIFEST = 'aerotex.json';
export const FORMAT = 'aerotex-project';
const STORE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'pdf', 'zip', 'gz', 'xz', 'mp4', 'woff', 'woff2', 'otf', 'ttf']);
const JUNK = /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini)(\/|$)/i;
const enc = new TextEncoder();

export function normalizePath(p) {
  p = String(p).trim().replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/^\.?\//, '').replace(/\/$/, '');
  if (!p) return '';
  const parts = p.split('/');
  if (parts.some(s => !s || s === '.' || s === '..' || /[<>:"|?*\u0000-\u001f]/.test(s))) return '';
  return parts.join('/');
}

export function guessCompiler(src) {
  const m = String(src || '').match(/%\s*!TeX\s+(?:TS-)?program\s*=\s*(\w+)/i);
  if (m && ENGINES[m[1].toLowerCase()]) return m[1].toLowerCase();
  if (/\\usepackage(\[[^\]]*\])?\{(fontspec|polyglossia|unicode-math)\}/.test(src || '')) return 'xelatex';
  return 'pdflatex';
}

export function mimeFor(path) {
  return { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', pdf: 'application/pdf', bmp: 'image/bmp', eps: 'application/postscript' }[ext(path)] || 'application/octet-stream';
}

/** Comando para compilar el proyecto con TeX Live/MiKTeX en una computadora */
export function buildCommand(compiler, main) {
  const flag = { pdflatex: '-pdf', xelatex: '-xelatex', lualatex: '-lualatex' }[compiler] || '-pdf';
  return `latexmk ${flag} -interaction=nonstopmode "${main}"`;
}

async function sha256(bytes) {
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function bytesOf(f) {
  return f.kind === 'text' ? enc.encode(f.content || '') : new Uint8Array(await f.content.arrayBuffer());
}

/**
 * Arma el .zip del proyecto y lo verifica.
 * project: { name, main, compiler, created, openTabs, activePath, expanded }
 * files:   Map path → { path, kind: 'text'|'binary'|'folder', content }
 * Devuelve { blob, manifest }.
 */
export async function buildProjectZip(project, files) {
  const zip = new JSZip();
  const list = [];
  const folders = [];
  const sorted = [...files.values()].sort((a, b) => a.path.localeCompare(b.path));
  for (const f of sorted) {
    if (f.kind === 'folder') {
      const p = f.path.replace(/\/$/, '');
      folders.push(p);
      zip.folder(p);
      continue;
    }
    if (f.path === MANIFEST) continue; // nombre reservado para el índice
    const bytes = await bytesOf(f);
    list.push({ path: f.path, size: bytes.length, sha256: await sha256(bytes) });
    zip.file(f.path, bytes, { binary: true, compression: STORE_EXT.has(ext(f.path)) ? 'STORE' : 'DEFLATE' });
  }
  const manifest = {
    format: FORMAT,
    version: 1,
    name: project.name,
    main: project.main,
    compiler: project.compiler || 'pdflatex',
    build: buildCommand(project.compiler, project.main),
    created: new Date(project.created || Date.now()).toISOString(),
    saved: new Date().toISOString(),
    generator: 'AeroTeX',
    files: list,
    folders,
    ui: { openTabs: project.openTabs || [], activePath: project.activePath || null, expanded: project.expanded || [] },
  };
  zip.file(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/zip', compression: 'DEFLATE', compressionOptions: { level: 6 } });

  // Verificación: abrir el .zip recién armado y comprobar cada archivo
  const check = await JSZip.loadAsync(blob);
  for (const it of list) {
    const e = check.file(it.path);
    if (!e) throw new Error(`Verificación del .zip: falta «${it.path}».`);
    const b = await e.async('uint8array');
    if (b.length !== it.size || (await sha256(b)) !== it.sha256) throw new Error(`Verificación del .zip: «${it.path}» quedó dañado.`);
  }
  if (!check.file(MANIFEST)) throw new Error('Verificación del .zip: falta el índice aerotex.json.');
  return { blob, manifest };
}

/**
 * Lee un .zip de proyecto (de AeroTeX, de Overleaf o armado a mano).
 * Devuelve { name, files:[{path,kind,content}], main, compiler, created, ui, warnings, hasManifest }.
 */
export async function readProjectZip(data, fallbackName = 'Proyecto') {
  const zip = await JSZip.loadAsync(data);
  const all = Object.values(zip.files).filter(e => !JUNK.test(e.name));
  const fileEntries = all.filter(e => !e.dir);
  if (!fileEntries.length) throw new Error('El .zip está vacío.');
  // Si todo está dentro de una única carpeta raíz, se quita ese nivel
  let prefix = '';
  const first = fileEntries[0].name.split('/')[0];
  if (fileEntries.every(e => e.name.startsWith(first + '/'))) prefix = first + '/';

  let manifest = null;
  const mEntry = zip.file(prefix + MANIFEST);
  if (mEntry) {
    try {
      const m = JSON.parse(await mEntry.async('string'));
      if (m && m.format === FORMAT) manifest = m;
    } catch (e) { /* índice ilegible: se ignora */ }
  }

  const files = [];
  const warnings = [];
  const filePaths = new Set();
  const hashes = new Map((manifest?.files || []).map(f => [f.path, f]));
  for (const e of fileEntries) {
    const rel = e.name.slice(prefix.length);
    if (!rel || (manifest && rel === MANIFEST)) continue;
    const path = normalizePath(rel);
    if (!path) { warnings.push(`Se omitió «${rel}» (nombre inválido).`); continue; }
    const bytes = await e.async('uint8array');
    const expected = hashes.get(path);
    if (expected && (bytes.length !== expected.size || (await sha256(bytes)) !== expected.sha256)) {
      warnings.push(`«${path}» no coincide con la huella guardada (el archivo pudo dañarse o editarse fuera de AeroTeX).`);
    }
    filePaths.add(path);
    if (isTextPath(path)) files.push({ path, kind: 'text', content: new TextDecoder('utf-8').decode(bytes) });
    else files.push({ path, kind: 'binary', content: new Blob([bytes], { type: mimeFor(path) }) });
  }
  if (manifest) {
    for (const f of manifest.files || []) if (!filePaths.has(f.path)) warnings.push(`Falta «${f.path}», que figura en el índice.`);
  }
  // Carpetas vacías (las del índice y las entradas de carpeta del .zip)
  const dirs = new Set([...(manifest?.folders || []), ...all.filter(e => e.dir).map(e => normalizePath(e.name.slice(prefix.length)))]);
  for (const d of dirs) {
    if (!d || [...filePaths].some(p => p.startsWith(d + '/'))) continue;
    files.push({ path: d + '/', kind: 'folder', content: '' });
  }

  const texts = files.filter(f => f.kind === 'text' && ext(f.path) === 'tex');
  const main = (manifest && filePaths.has(manifest.main) && manifest.main)
    || texts.find(f => f.path === 'main.tex')?.path
    || texts.find(f => /\\documentclass/.test(f.content) && !f.path.includes('/'))?.path
    || texts.find(f => /\\documentclass/.test(f.content))?.path
    || texts[0]?.path || 'main.tex';
  const compiler = (manifest && ENGINES[manifest.compiler] && manifest.compiler)
    || guessCompiler(files.find(f => f.path === main)?.content || '');
  return {
    name: manifest?.name || fallbackName,
    files, main, compiler,
    created: manifest?.created ? Date.parse(manifest.created) || Date.now() : Date.now(),
    ui: manifest?.ui || null,
    warnings,
    hasManifest: !!manifest,
  };
}
