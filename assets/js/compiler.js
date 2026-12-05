// =========================================================================
//  compiler.js — servicios de compilación LaTeX en la nube.
//
//  • YtoTech (latex-on-http, https://latex.ytotech.com): TeX Live completo,
//    latexmk (bibliografía y pasadas automáticas), imágenes binarias y log
//    de errores. Responde con CORS, así que el PDF llega directo al visor.
//  • TeXLive.net (https://texlive.net): respaldo. No admite CORS, por lo
//    que el resultado se muestra en el visor nativo del navegador y solo
//    se envían archivos de texto (las imágenes se reemplazan por recuadros).
// =========================================================================

export const SERVERS = {
  ytotech: {
    id: 'ytotech', name: 'YtoTech', url: 'https://latex.ytotech.com/builds/sync',
    description: 'TeX Live completo, imágenes, bibliografía (biber/bibtex) y lista de errores. Recomendado.'
  },
  texlivenet: {
    id: 'texlivenet', name: 'TeXLive.net', url: 'https://texlive.net/cgi-bin/latexcgi',
    description: 'Respaldo. Solo archivos de texto (las imágenes aparecen como recuadros) y sin lista de errores.'
  }
};

export const ENGINES = {
  pdflatex: { id: 'pdflatex', name: 'pdfLaTeX', description: 'Rápido y compatible. Recomendado.' },
  xelatex: { id: 'xelatex', name: 'XeLaTeX', description: 'Fuentes del sistema (fontspec) y Unicode completo.' },
  lualatex: { id: 'lualatex', name: 'LuaLaTeX', description: 'Más lento: en documentos grandes puede superar el tiempo del servidor.' }
};

const b64Cache = new WeakMap();

function blobToBase64(blob) {
  if (b64Cache.has(blob)) return Promise.resolve(b64Cache.get(blob));
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      const s = String(fr.result);
      const b64 = s.slice(s.indexOf(',') + 1);
      b64Cache.set(blob, b64);
      resolve(b64);
    };
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let lastRequestAt = 0;

/**
 * Compila con YtoTech.
 * @param {object} o { files: Map<path,{kind,content}>, main, engine, haltOnError, signal, onRetry }
 * @returns {Promise<{ok, pdf?:Uint8Array, log?:string, toolLog?:string, errorCode?, message?, status?}>}
 */
export async function compileYtoTech({ files, main, engine = 'pdflatex', haltOnError = true, signal, onRetry }) {
  const resources = [];
  let payloadBytes = 0;
  for (const [path, f] of files) {
    if (f.kind === 'folder') continue;
    const r = { path };
    if (f.kind === 'text') { r.content = f.content; payloadBytes += f.content.length; }
    else { r.file = await blobToBase64(f.content); payloadBytes += r.file.length; }
    if (path === main) r.main = true;
    resources.push(r);
  }
  if (!resources.some(r => r.main)) {
    return { ok: false, errorCode: 'NO_MAIN', message: `No existe el archivo principal «${main}».` };
  }
  const body = JSON.stringify({
    compiler: engine,
    resources,
    options: {
      compiler: { halt_on_error: !!haltOnError },
      response: { log_files_on_failure: true }
    }
  });

  for (let attempt = 0; attempt < 4; attempt++) {
    // Límite de frecuencia del servicio público: espaciar las solicitudes
    const wait = 900 - (Date.now() - lastRequestAt);
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    let res;
    try {
      res = await fetch(SERVERS.ytotech.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body, signal, credentials: 'omit', mode: 'cors'
      });
    } catch (err) {
      if (err.name === 'AbortError') return { ok: false, errorCode: 'ABORTED', message: 'Compilación cancelada.' };
      return { ok: false, errorCode: 'NETWORK', message: 'No se pudo conectar con el servidor de compilación (¿sin internet o servicio caído?).' };
    }
    if (res.status === 429 || res.status === 503) {
      onRetry && onRetry(attempt + 1);
      await sleep(1200 * (attempt + 1));
      continue;
    }
    const ctype = res.headers.get('content-type') || '';
    if (res.ok && ctype.includes('pdf')) {
      const buf = new Uint8Array(await res.arrayBuffer());
      return { ok: true, pdf: buf, payloadBytes };
    }
    if (res.status === 413) {
      return { ok: false, errorCode: 'TOO_LARGE', status: 413, message: 'El proyecto es demasiado grande para el servidor. Reducí el tamaño de las imágenes (por ejemplo, exportalas en JPG o a menor resolución).' };
    }
    let data = null;
    const text = await res.text().catch(() => '');
    try { data = JSON.parse(text); } catch (e) { /* no es JSON */ }
    if (data) {
      const logs = data.log_files || {};
      const names = Object.keys(logs);
      const mainLog = names.find(n => /__main_document__\.log$/.test(n)) || names.find(n => n.endsWith('.log')) || names[0];
      return {
        ok: false,
        errorCode: data.error || 'ERROR',
        status: res.status,
        log: mainLog ? logs[mainLog] : '',
        toolLog: data.logs || '',
        message: describeServerError(data.error, res.status)
      };
    }
    return { ok: false, errorCode: 'HTTP_' + res.status, status: res.status, message: `El servidor respondió ${res.status}. ${text.slice(0, 200)}` };
  }
  return { ok: false, errorCode: 'RATE_LIMIT', message: 'El servidor está recibiendo demasiadas solicitudes. Esperá unos segundos y volvé a compilar.' };
}

function describeServerError(code, status) {
  switch (code) {
    case 'COMPILATION_ERROR': return 'La compilación falló: revisá la lista de problemas.';
    case 'INVALID_PAYLOAD': case 'INVALID_JSON': return 'El servidor rechazó el proyecto (formato inválido).';
    case 'SERVER_ERROR': return 'Error interno del servidor de compilación. Reintentá en unos segundos.';
    default: return `Error del servidor (${code || status}).`;
  }
}

/**
 * Compila con TeXLive.net enviando un formulario a un <iframe>.
 * @returns {Promise<{ok, skippedBinary:number, message?}>}
 */
export function compileTeXLiveNet({ files, main, engine = 'pdflatex', iframe }) {
  return new Promise((resolve) => {
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = SERVERS.texlivenet.url;
    form.enctype = 'multipart/form-data';
    form.target = iframe.name;
    form.style.display = 'none';
    const add = (name, value, multiline = false) => {
      const el = document.createElement(multiline ? 'textarea' : 'input');
      el.name = name;
      el.value = value;
      form.append(el);
    };
    add('engine', engine);
    add('return', 'pdfjs'); // visor PDF.js del propio servicio: funciona aunque el navegador no muestre PDF
    let skipped = 0;
    let hasMain = false;
    const binaries = [...files.values()].filter(f => f.kind === 'binary');
    // TeXLive.net no acepta subcarpetas ni caracteres especiales en los nombres:
    // se "aplanan" las rutas (secciones/intro.tex → secciones__intro.tex) y se
    // reescriben las referencias (\input, \include, \lstinputlisting, .bib…).
    const flat = (p) => p.replace(/\//g, '__').replace(/[^A-Za-z0-9._-]/g, '_');
    const renames = [];
    for (const [path, f] of files) {
      if (f.kind === 'text' && path !== main && flat(path) !== path) renames.push([path, flat(path)]);
    }
    renames.sort((a, b) => b[0].length - a[0].length);
    const rewrite = (content) => {
      for (const [from, to] of renames) {
        const fromBase = from.replace(/\.[^./]+$/, ''), fromExt = from.slice(fromBase.length);
        const toBase = to.slice(0, to.length - fromExt.length);
        const re = new RegExp('([{,]\\s*)(?:\\./)?' + escapeRe(fromBase) + '(' + escapeRe(fromExt) + ')?(?=\\s*[},])', 'g');
        content = content.replace(re, (m, pre, e) => pre + toBase + (e || ''));
      }
      return content;
    };
    for (const [path, f] of files) {
      if (f.kind === 'binary') { skipped++; continue; }
      if (f.kind !== 'text') continue;
      let name = flat(path);
      let content = rewrite(f.content);
      if (path === main) {
        name = 'document.tex';
        hasMain = true;
        if (binaries.length) content = GRAPHICS_PLACEHOLDER + content;
      } else if (name === 'document.tex') {
        continue; // reservado por el servicio para el archivo principal
      }
      add('filename[]', name);
      add('filecontents[]', content, true);
    }
    if (!hasMain) return resolve({ ok: false, message: `No existe el archivo principal «${main}».` });
    document.body.append(form);
    let settled = false;
    const finish = (r) => { if (settled) return; settled = true; clearTimeout(timer); iframe.removeEventListener('load', onLoad); form.remove(); resolve(r); };
    const onLoad = () => finish({ ok: true, skippedBinary: skipped });
    const timer = setTimeout(() => finish({ ok: false, skippedBinary: skipped, message: 'TeXLive.net no respondió a tiempo.' }), 180000);
    iframe.addEventListener('load', onLoad);
    form.submit();
  });
}

// Reemplaza \includegraphics por un recuadro cuando las imágenes no pueden enviarse.
const GRAPHICS_PLACEHOLDER =
  '\\makeatletter\\def\\aerotex@ph{\\RenewDocumentCommand\\includegraphics{s O{} m}{\\fbox{\\parbox[c][2.4cm][c]{0.45\\linewidth}' +
  '{\\centering\\ttfamily\\footnotesize [imagen no enviada a TeXLive.net]\\\\\\detokenize{##3}}}}}' +
  '\\AddToHook{begindocument/before}{\\@ifpackageloaded{graphicx}{\\aerotex@ph}{}}\\makeatother\n';
