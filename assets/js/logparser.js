// =========================================================================
//  logparser.js — interpreta el .log de LaTeX y devuelve una lista de
//  problemas {level, file, line, message, context, hint}, con
//  explicaciones en castellano para los errores más comunes.
// =========================================================================

const HINTS = [
  [/Undefined control sequence/i, 'Comando no definido: revisá que esté bien escrito o cargá el paquete que lo define con \\usepackage{…}.'],
  [/Missing \$ inserted/i, 'Hay un símbolo matemático (_ ^ \\alpha \\frac …) fuera del modo matemático. Encerralo entre $ … $.'],
  [/Missing \} inserted|Extra \}, or forgotten|Too many \}'s|Missing \{ inserted|Runaway argument/i, 'Llaves desbalanceadas: cada { necesita su } correspondiente.'],
  [/Environment .* undefined/i, 'Entorno no definido: está mal escrito o falta cargar el paquete que lo provee.'],
  [/\\begin\{.*\} on input line .* ended by \\end/i, 'Los \\begin{…} y \\end{…} no coinciden: revisá el orden de apertura y cierre.'],
  [/\\begin\{document\} ended by|Missing \\begin\{document\}/i, 'Hay texto antes de \\begin{document} o falta esa línea.'],
  [/File `(.*)' not found|Unable to load picture or PDF file|cannot find image file/i, 'No se encontró el archivo: verificá el nombre, la extensión y la carpeta (se distinguen mayúsculas y minúsculas).'],
  [/Misplaced alignment tab character &/i, 'Hay un & fuera de una tabla o entorno de alineación. Para escribir el símbolo usá \\&.'],
  [/Paragraph ended before .* was complete/i, 'Un argumento quedó abierto antes de una línea en blanco: falta cerrar una llave.'],
  [/Missing number, treated as zero/i, 'Se esperaba un número (por ejemplo en una longitud, \\qty o \\num).'],
  [/Illegal unit of measure/i, 'Falta la unidad en una longitud (pt, cm, mm, \\textwidth …).'],
  [/Double (superscript|subscript)/i, 'Doble ^ o _: agrupá con llaves, por ejemplo x^{a^{b}}.'],
  [/Option clash for package/i, 'Un paquete se cargó dos veces con opciones distintas.'],
  [/Can be used only in preamble/i, 'Ese comando solo puede ir en el preámbulo (antes de \\begin{document}).'],
  [/Unicode character .* not set up for use with LaTeX|Invalid UTF-8 byte sequence/i, 'Carácter no soportado por pdfLaTeX: reemplazalo por su comando o compilá con XeLaTeX.'],
  [/Dimension too large/i, 'Número demasiado grande para TeX (frecuente en pgfplots: ajustá los límites de los ejes).'],
  [/Illegal parameter number|You can't use `macro parameter character #'/i, 'Uso de # inválido: para escribir el símbolo usá \\#.'],
  [/Text line contains an invalid character/i, 'El archivo contiene un carácter inválido (posiblemente pegado desde otro programa).'],
  [/There's no line here to end/i, 'Hay un \\\\ (salto de línea) donde no corresponde, por ejemplo al inicio de un párrafo.'],
  [/Not in outer par mode/i, 'Una figura o tabla quedó dentro de otro entorno que no la admite.'],
  [/Too many unprocessed floats/i, 'Demasiadas figuras/tablas seguidas sin texto: agregá \\clearpage o usá la opción [H].'],
  [/Float\(s\) lost/i, 'Se perdió una figura o tabla: suele pasar si está dentro de un \\parbox o minipage.'],
  [/LaTeX Error: Command .* already defined/i, 'Ese comando ya existe: usá \\renewcommand o elegí otro nombre.'],
  [/Undefined (citation|reference)|Citation .* undefined|Reference .* undefined|There were undefined references/i, 'Referencia sin definir: revisá la etiqueta (\\label) o la clave en el archivo .bib.'],
  [/Label .* multiply defined/i, 'La misma etiqueta \\label se usó dos veces.'],
  [/Overfull \\hbox/i, 'Una línea sobresale del margen derecho (palabra muy larga, URL o tabla ancha).'],
  [/Underfull \\hbox/i, 'Línea con espaciado excesivo; suele no ser grave.'],
  [/Font .* not found|Font shape .* undefined/i, 'Fuente no disponible: se usará una alternativa.'],
  [/Emergency stop|Fatal error occurred|==> Fatal error/i, 'La compilación se detuvo: corregí primero el primer error de la lista.'],
  [/biber|\.bcf|bibtex|\.bbl/i, 'Problema con la bibliografía: revisá la sintaxis del archivo .bib (comas, llaves y claves únicas).'],
];

export function hintFor(message) {
  for (const [re, hint] of HINTS) if (re.test(message)) return hint;
  return '';
}

const FILE_LINE_ERR = /^(?:\.\/)?([^\s:][^:]*?\.(?:tex|sty|cls|bib|ltx|def|cfg|clo|bbx|cbx|lbx|ldf|dtx|tikz|pgf)):(\d+):\s(.*)$/;

/**
 * @param {string} log   texto completo del .log
 * @param {object} opts  { mainFile: 'main.tex', mainAlias: '__main_document__.tex' }
 */
export function parseLatexLog(log, { mainFile = 'main.tex', mainAliases = [] } = {}) {
  if (!log) return [];
  const aliases = new Set(['__main_document__.tex', 'document.tex', ...mainAliases]);
  const mapFile = (f) => {
    if (!f) return f;
    f = f.replace(/^\.\//, '');
    return aliases.has(f) ? mainFile : f;
  };
  // Los logs de TeX cortan las líneas a 79 caracteres; se unen las que continúan.
  const lines = log.replace(/\r/g, '').split('\n');
  const out = [];
  const seen = new Set();
  const push = (p) => {
    const key = p.level + '|' + p.file + '|' + p.line + '|' + p.message;
    if (seen.has(key)) return;
    seen.add(key);
    p.hint = p.hint || hintFor(p.message + ' ' + (p.context || ''));
    out.push(p);
  };

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];

    // 1) Error en formato archivo:línea:mensaje (opción -file-line-error)
    let m = ln.match(FILE_LINE_ERR);
    if (m && !/^\s/.test(ln)) {
      let msg = m[3];
      let j = i + 1;
      // continuación del mensaje cortado a 79 columnas
      while (ln.length >= 79 && j < lines.length && lines[j] && !lines[j].startsWith('l.') && msg.length < 400 && !FILE_LINE_ERR.test(lines[j])) {
        msg += lines[j]; j++;
        if (lines[j - 1].length < 79) break;
      }
      if (/^\s*==> Fatal error/.test(msg)) continue; // repetición del error anterior
      const ctx = collectContext(lines, i + 1);
      push({ level: 'error', file: mapFile(m[1]), line: +m[2], message: cleanMsg(msg), context: ctx });
      continue;
    }

    // 2) Error clásico "! Mensaje" seguido de "l.123 ..."
    if (ln.startsWith('! ')) {
      let msg = ln.slice(2);
      let lineNo = null;
      let ctx = '';
      for (let j = i + 1; j < Math.min(lines.length, i + 14); j++) {
        const lm = lines[j].match(/^l\.(\d+)\s?(.*)$/);
        if (lm) { lineNo = +lm[1]; ctx = (lm[2] || '').trim(); break; }
      }
      // Evitar duplicar el error si ya apareció en formato archivo:línea
      if (!out.some(p => p.level === 'error' && p.line === lineNo && msg.includes(p.message.slice(0, 20)))) {
        push({ level: 'error', file: null, line: lineNo, message: cleanMsg(msg), context: ctx });
      }
      continue;
    }

    // 3) Advertencias de LaTeX, paquetes y clases
    m = ln.match(/^(LaTeX|Package (\S+)|Class (\S+)|LaTeX Font|pdfTeX) Warning: (.*)$/);
    if (m) {
      let msg = m[4];
      const pkg = m[2] || m[3] || '';
      let j = i + 1;
      // líneas de continuación: "(paquete)    texto" o texto cortado a 79 col
      while (j < lines.length && lines[j] && (lines[j].startsWith('(' + pkg + ')') || (pkg === '' && /^ {2,}\S/.test(lines[j])) || lines[j - 1].length >= 79) && j < i + 8) {
        msg += ' ' + lines[j].replace(/^\([^)]*\)\s*/, '').trim();
        j++;
      }
      msg = msg.replace(/\s+/g, ' ').trim();
      const lm = msg.match(/on input line (\d+)/);
      if (/^Font/.test(m[1]) && /Size substitutions|Some font shapes were not available/.test(msg)) continue;
      if (NOISE.test(msg)) continue;
      push({ level: 'warning', file: null, line: lm ? +lm[1] : null, message: (pkg ? `[${pkg}] ` : '') + msg });
      continue;
    }

    // 4) Cajas sobrellenadas / subllenadas
    m = ln.match(/^(Overfull|Underfull) \\[hv]box \((.*?)\) .*?(?:at lines? (\d+)(?:--(\d+))?)?$/);
    if (m && m[1] === 'Overfull') {
      push({ level: 'info', file: null, line: m[3] ? +m[3] : null, message: `Caja sobrellenada (${m[2]})` });
      continue;
    }
  }
  const rank = { error: 0, warning: 1, info: 2 };
  // Si hubo errores, las referencias/citas "indefinidas" suelen ser consecuencia
  // de que la compilación se detuvo antes de la segunda pasada: se omiten.
  const hasError = out.some(p => p.level === 'error');
  const list = hasError ? out.filter(p => !(p.level === 'warning' && /(Reference|Citation) .* undefined|undefined (references|citations)/i.test(p.message))) : out;
  return list.sort((a, b) => rank[a.level] - rank[b.level]);
}

// Advertencias inofensivas que solo agregan ruido a la lista
const NOISE = /Shell escape feature is not enabled|Unused global option\(s\)|Writing (?:file|or overwriting file)|You have requested package|Please \(re\)run Biber|rerunfilecheck|No \\author given|There were undefined references|Label\(s\) may have changed/;

function collectContext(lines, start) {
  for (let j = start; j < Math.min(lines.length, start + 14); j++) {
    const lm = lines[j].match(/^l\.(\d+)\s?(.*)$/);
    if (lm) {
      const after = lines[j + 1] && /^\s+\S/.test(lines[j + 1]) ? lines[j + 1].trim() : '';
      return ((lm[2] || '') + (after ? ' ⟨…⟩ ' + after : '')).trim();
    }
  }
  return '';
}

function cleanMsg(s) {
  return s.replace(/\s+/g, ' ').replace(/^LaTeX Error:\s*/, '').trim();
}

/** Mensajes útiles de la salida de latexmk/biber cuando no hay error de TeX identificable */
export function parseToolOutput(text) {
  if (!text) return [];
  const out = [];
  for (const ln of text.split('\n')) {
    const m = ln.match(/^(ERROR|WARN) - (.*)$/); // biber
    if (m) out.push({ level: m[1] === 'ERROR' ? 'error' : 'warning', file: null, line: null, message: '[biber] ' + m[2], hint: m[1] === 'ERROR' ? hintFor('biber') : '' });
    const b = ln.match(/^(?:I couldn't open|I found no|Repeated entry|Warning--)(.*)$/); // bibtex
    if (b) out.push({ level: /^Warning/.test(ln) ? 'warning' : 'error', file: null, line: null, message: '[bibtex] ' + ln.trim(), hint: hintFor('bibtex') });
    if (/Compilation timeout|timed out/i.test(ln)) out.push({ level: 'error', file: null, line: null, message: 'El servidor cortó la compilación por exceso de tiempo.', hint: 'Probá con pdfLaTeX (más rápido que LuaLaTeX), reducí el tamaño de las imágenes o compilá por partes.' });
  }
  return out;
}
