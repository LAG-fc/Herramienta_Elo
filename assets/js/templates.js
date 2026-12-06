// =========================================================================
//  templates.js — catálogo de plantillas (carpeta /templates del sitio).
// =========================================================================
import { isTextPath } from './latex-tools.js';

const FALLBACK = {
  version: 1,
  templates: [{
    id: 'documento-en-blanco', name: 'Documento en blanco', main: 'main.tex', compiler: 'pdflatex',
    description: 'Artículo mínimo en castellano.', files: ['main.tex'], embedded: {
      'main.tex': '\\documentclass[11pt, a4paper]{article}\n\\usepackage[T1]{fontenc}\n\\usepackage{lmodern}\n\\usepackage[spanish, es-tabla, es-noshorthands]{babel}\n\\usepackage[a4paper, margin=2.5cm]{geometry}\n\\usepackage{amsmath, amssymb, siunitx, graphicx, booktabs, hyperref}\n\\sisetup{output-decimal-marker={,}, per-mode=symbol}\n\n\\title{Título del documento}\n\\author{Apellido, Nombre}\n\\date{\\today}\n\n\\begin{document}\n\\maketitle\n\n\\section{Introducción}\nEscribí acá.\n\n\\end{document}\n'
    }
  }]
};

let catalogPromise = null;

export function loadCatalog() {
  if (!catalogPromise) {
    catalogPromise = fetch('templates/templates.json', { cache: 'no-cache' })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .catch((err) => { console.warn('[AeroTeX] No se pudo leer el catálogo de plantillas:', err); return FALLBACK; });
  }
  return catalogPromise;
}

/** Descarga los archivos de una plantilla → [{path, kind, content}] */
export async function loadTemplateFiles(tpl) {
  if (tpl.embedded) {
    return Object.entries(tpl.embedded).map(([path, content]) => ({ path, kind: 'text', content }));
  }
  const out = [];
  await Promise.all(tpl.files.map(async (path) => {
    const url = `templates/${tpl.id}/${path.split('/').map(encodeURIComponent).join('/')}`;
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`No se pudo descargar ${path} (HTTP ${res.status})`);
    if (isTextPath(path)) out.push({ path, kind: 'text', content: await res.text() });
    else out.push({ path, kind: 'binary', content: await res.blob() });
  }));
  // conservar el orden del catálogo
  out.sort((a, b) => tpl.files.indexOf(a.path) - tpl.files.indexOf(b.path));
  return out;
}

/** Miniatura SVG ilustrativa de cada plantilla */
export function templateThumb(id) {
  const page = (inner) => `<svg viewBox="0 0 70 92" xmlns="http://www.w3.org/2000/svg"><rect x="0.5" y="0.5" width="69" height="91" rx="1.5" fill="#fff" stroke="#c9d1db"/>${inner}</svg>`;
  const lines = (y0, n, w = 50, x = 10, gap = 4) => Array.from({ length: n }, (_, i) => `<rect x="${x}" y="${y0 + i * gap}" width="${i === n - 1 ? w * 0.6 : w}" height="1.6" rx=".8" fill="#c4ccd6"/>`).join('');
  if (id === 'utn-frh-informe') {
    return page(
      `<rect x="8" y="7" width="9" height="9" fill="none" stroke="#9aa6b5" stroke-width=".7"/>` +
      `<rect x="20" y="8" width="34" height="2.4" fill="#18212c"/><rect x="20" y="12.5" width="22" height="1.6" fill="#5a6676"/>` +
      `<rect x="8" y="19" width="54" height="1" fill="#0B4F8A"/>` +
      `<rect x="8" y="32" width="24" height="1.4" fill="#0B4F8A"/>` +
      `<rect x="8" y="36" width="50" height="3.4" fill="#18212c"/><rect x="8" y="41" width="34" height="3.4" fill="#18212c"/>` +
      `<rect x="8" y="47" width="40" height="1.6" fill="#8b96a4"/>` +
      `<rect x="8" y="60" width="54" height=".6" fill="#18212c"/>` + lines(63, 4, 50, 8, 3.2) + `<rect x="8" y="76" width="54" height=".6" fill="#18212c"/>` +
      `<rect x="8" y="80" width="54" height="7" fill="none" stroke="#9aa6b5" stroke-width=".6"/>`
    );
  }
  if (id === 'utn-frh-tp') {
    return page(
      `<rect x="7" y="7" width="56" height="15" rx="1" fill="none" stroke="#0B4F8A" stroke-width=".8"/><rect x="10" y="10" width="30" height="2.4" fill="#18212c"/>` + lines(15, 2, 40, 10, 3) +
      `<rect x="7" y="26" width="56" height="4" fill="#0B4F8A"/><rect x="7" y="30" width="56" height="9" fill="#e8eff7"/>` + lines(32, 2, 48, 10, 3) +
      `<rect x="10" y="43" width="16" height="1.6" fill="#0B4F8A"/>` + lines(47, 3, 50, 10, 3.4) +
      `<rect x="25" y="59" width="20" height="5" fill="#eef3fa" stroke="#0B4F8A" stroke-width=".6"/>` +
      `<rect x="7" y="69" width="56" height="4" fill="#0B4F8A"/><rect x="7" y="73" width="56" height="8" fill="#e8eff7"/>`
    );
  }
  return page(`<rect x="15" y="12" width="40" height="3" fill="#18212c"/><rect x="24" y="18" width="22" height="1.6" fill="#8b96a4"/>` +
    `<rect x="10" y="28" width="22" height="2.4" fill="#18212c"/>` + lines(34, 6, 50, 10, 4) + lines(62, 4, 50, 10, 4));
}
