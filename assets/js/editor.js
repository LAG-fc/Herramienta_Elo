// =========================================================================
//  editor.js — editor de código (Ace) con modo LaTeX, tema propio,
//  autocompletado contextual (\ref, \cite, \begin, rutas), fragmentos y
//  acciones de la barra de herramientas.
// =========================================================================
import { modeFor, collectLabels, collectBibEntries, ext, IMAGE_EXTENSIONS } from './latex-tools.js';
import { openMenu, closeMenu, h } from './ui.js';

/* global ace */
const Range = ace.require('ace/range').Range;
const langTools = ace.require('ace/ext/language_tools');
const { snippetManager } = ace.require('ace/snippets');

ace.config.set('basePath', 'vendor/ace');
ace.config.set('modePath', 'vendor/ace');
ace.config.set('themePath', 'vendor/ace');

// Tema propio: los colores vienen de variables CSS (ver app.css → .ace-aerotex)
for (const dark of [true, false]) {
  ace.define(`ace/theme/aerotex_${dark ? 'dark' : 'light'}`, ['require', 'exports', 'module'], (require, exports) => {
    exports.isDark = dark;
    exports.cssClass = 'ace-aerotex';
    exports.cssText = '.ace-aerotex{}';
  });
}

// ------------------------------------------------------------------ Fragmentos
const SNIPPETS = `
snippet fig
	\\begin{figure}[H]
		\\centering
		\\includegraphics[width=\${1:0.8}\\textwidth]{\${2:figuras/archivo.png}}
		\\caption{\${3:Descripción de la figura.}}
		\\label{fig:\${4:etiqueta}}
	\\end{figure}
snippet tab
	\\begin{table}[H]
		\\centering
		\\caption{\${1:Descripción de la tabla.}}
		\\label{tab:\${2:etiqueta}}
		\\begin{tabular}{\${3:l c c}}
			\\toprule
			\${4:Magnitud} & \${5:Valor} & \${6:Unidad} \\\\\\\\
			\\midrule
			 &  &  \\\\\\\\
			\\bottomrule
		\\end{tabular}
	\\end{table}
snippet eq
	\\begin{equation}
		\${1:F = m\\,a}
		\\label{eq:\${2:etiqueta}}
	\\end{equation}
snippet ali
	\\begin{align}
		\${1:a} &= \${2:b} \\\\\\\\
		\${3:c} &= \${4:d}
	\\end{align}
snippet item
	\\begin{itemize}
		\\item \${1}
	\\end{itemize}
snippet enum
	\\begin{enumerate}
		\\item \${1}
	\\end{enumerate}
snippet sec
	\\section{\${1:Título}}\\label{sec:\${2:etiqueta}}
	\${3}
snippet sub
	\\subsection{\${1:Título}}
	\${2}
snippet code
	\\begin{lstlisting}[language=\${1:Python}, caption={\${2:Descripción}}]
	\${3}
	\\end{lstlisting}
snippet plot
	\\begin{tikzpicture}
		\\begin{axis}[xlabel={\${1:$x$}}, ylabel={\${2:$y$}}, width=0.8\\textwidth, height=6cm]
			\\addplot[thick, domain=\${3:0:10}] {\${4:x^2}};
		\\end{axis}
	\\end{tikzpicture}
`;
snippetManager.register(snippetManager.parseSnippetFile(SNIPPETS), 'latex');

// ------------------------------------------------------------------ Datos de autocompletado
const CMDS = [
  // [comando, fragmento, descripción]
  ['section', '\\section{${1}}', 'Sección'], ['subsection', '\\subsection{${1}}', 'Subsección'],
  ['subsubsection', '\\subsubsection{${1}}', 'Subsubsección'], ['paragraph', '\\paragraph{${1}}', 'Párrafo con título'],
  ['textbf', '\\textbf{${1}}', 'Negrita'], ['textit', '\\textit{${1}}', 'Cursiva'], ['emph', '\\emph{${1}}', 'Énfasis'],
  ['underline', '\\underline{${1}}', 'Subrayado'], ['texttt', '\\texttt{${1}}', 'Monoespaciado'], ['textsc', '\\textsc{${1}}', 'Versalitas'],
  ['label', '\\label{${1}}', 'Etiqueta'], ['ref', '\\ref{${1}}', 'Referencia'], ['cref', '\\cref{${1}}', 'Referencia con nombre (cleveref)'],
  ['Cref', '\\Cref{${1}}', 'Referencia con nombre, mayúscula'], ['eqref', '\\eqref{${1}}', 'Referencia a ecuación'], ['pageref', '\\pageref{${1}}', 'Número de página'],
  ['cite', '\\cite{${1}}', 'Cita bibliográfica'], ['footnote', '\\footnote{${1}}', 'Nota al pie'], ['url', '\\url{${1}}', 'Dirección web'],
  ['href', '\\href{${1:url}}{${2:texto}}', 'Enlace'], ['includegraphics', '\\includegraphics[width=${1:0.8}\\textwidth]{${2}}', 'Imagen'],
  ['caption', '\\caption{${1}}', 'Epígrafe'], ['centering', '\\centering', 'Centrar'], ['item', '\\item ', 'Ítem de lista'],
  ['begin', '\\begin{${1:entorno}}\n\t${2}\n\\end{${1:entorno}}', 'Entorno'], ['input', '\\input{${1}}', 'Incluir archivo .tex'],
  ['frac', '\\frac{${1}}{${2}}', 'Fracción'], ['dfrac', '\\dfrac{${1}}{${2}}', 'Fracción grande'], ['tfrac', '\\tfrac{${1}}{${2}}', 'Fracción chica'],
  ['sqrt', '\\sqrt{${1}}', 'Raíz'], ['sum', '\\sum_{${1:i=1}}^{${2:n}}', 'Sumatoria'], ['int', '\\int_{${1:a}}^{${2:b}} ${3} \\dif ${4:x}', 'Integral'],
  ['iint', '\\iint', 'Integral doble'], ['oint', '\\oint', 'Integral de línea'], ['lim', '\\lim_{${1:x \\to 0}}', 'Límite'],
  ['partial', '\\partial', '∂'], ['nabla', '\\nabla', '∇'], ['infty', '\\infty', '∞'], ['cdot', '\\cdot', '·'], ['times', '\\times', '×'],
  ['approx', '\\approx', '≈'], ['leq', '\\leq', '≤'], ['geq', '\\geq', '≥'], ['neq', '\\neq', '≠'], ['pm', '\\pm', '±'], ['propto', '\\propto', '∝'],
  ['rightarrow', '\\rightarrow', '→'], ['Rightarrow', '\\Rightarrow', '⇒'], ['Longrightarrow', '\\Longrightarrow', '⟹'],
  ['left(', '\\left( ${1} \\right)', 'Paréntesis ajustables'], ['left[', '\\left[ ${1} \\right]', 'Corchetes ajustables'],
  ['vec', '\\vec{${1}}', 'Vector (flecha)'], ['vect', '\\vect{${1}}', 'Vector en negrita (plantilla)'], ['hat', '\\hat{${1}}', 'Sombrero'],
  ['bar', '\\bar{${1}}', 'Barra'], ['dot', '\\dot{${1}}', 'Derivada temporal'], ['ddot', '\\ddot{${1}}', 'Segunda derivada'],
  ['mathrm', '\\mathrm{${1}}', 'Texto recto en fórmula'], ['mathbf', '\\mathbf{${1}}', 'Negrita en fórmula'], ['mathcal', '\\mathcal{${1}}', 'Caligráfica'],
  ['bm', '\\bm{${1}}', 'Símbolo en negrita'], ['text', '\\text{${1}}', 'Texto dentro de fórmula'], ['quad', '\\quad', 'Espacio'], ['qquad', '\\qquad', 'Espacio doble'],
  ['qty', '\\qty{${1:valor}}{${2:\\meter}}', 'Magnitud con unidad (siunitx)'], ['unit', '\\unit{${1:\\meter\\per\\second}}', 'Unidad (siunitx)'],
  ['num', '\\num{${1}}', 'Número formateado (siunitx)'], ['ang', '\\ang{${1}}', 'Ángulo en grados (siunitx)'],
  ['qtyrange', '\\qtyrange{${1}}{${2}}{${3:\\meter}}', 'Rango con unidad'], ['dif', '\\dif ', 'Diferencial (plantilla)'],
  ['resultado', '\\resultado{${1}}', 'Resultado recuadrado (plantilla)'], ['Rey', '\\Rey', 'Número de Reynolds (plantilla)'], ['Mach', '\\Mach', 'Número de Mach (plantilla)'],
  ['toprule', '\\toprule', 'Línea superior (booktabs)'], ['midrule', '\\midrule', 'Línea media (booktabs)'], ['bottomrule', '\\bottomrule', 'Línea inferior (booktabs)'],
  ['multicolumn', '\\multicolumn{${1:2}}{${2:c}}{${3}}', 'Celda combinada'], ['multirow', '\\multirow{${1:2}}{*}{${2}}', 'Celda combinada vertical'],
  ['hline', '\\hline', 'Línea horizontal'], ['newpage', '\\newpage', 'Página nueva'], ['clearpage', '\\clearpage', 'Página nueva (vacía flotantes)'],
  ['tableofcontents', '\\tableofcontents', 'Índice'], ['listoffigures', '\\listoffigures', 'Índice de figuras'], ['listoftables', '\\listoftables', 'Índice de tablas'],
  ['usepackage', '\\usepackage{${1}}', 'Cargar paquete'], ['documentclass', '\\documentclass[${1:11pt,a4paper}]{${2:article}}', 'Clase del documento'],
  ['maketitle', '\\maketitle', 'Título'], ['today', '\\today', 'Fecha de hoy'], ['noindent', '\\noindent', 'Sin sangría'],
  ['vspace', '\\vspace{${1:1em}}', 'Espacio vertical'], ['hspace', '\\hspace{${1:1em}}', 'Espacio horizontal'],
  ['small', '\\small', 'Letra chica'], ['footnotesize', '\\footnotesize', 'Letra más chica'], ['large', '\\large', 'Letra grande'], ['Large', '\\Large', 'Letra más grande'],
  ['printbibliography', '\\printbibliography', 'Lista de referencias'], ['addbibresource', '\\addbibresource{${1:referencias.bib}}', 'Archivo .bib'],
  ['lstinputlisting', '\\lstinputlisting[language=${1:Python}]{${2}}', 'Código desde archivo'],
  ['ldots', '\\ldots', '…'], ['degree', '\\degree', '° (gensymb)'], ['si', '\\si{${1}}', 'Unidad (siunitx, antiguo)'], ['SI', '\\SI{${1}}{${2}}', 'Magnitud (siunitx, antiguo)'],
];
const GREEK = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'zeta', 'eta', 'theta', 'vartheta', 'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi', 'pi', 'rho', 'sigma', 'tau', 'upsilon', 'phi', 'varphi', 'chi', 'psi', 'omega', 'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Phi', 'Psi', 'Omega'];
for (const g of GREEK) CMDS.push([g, '\\' + g, 'Letra griega']);

const ENVS = [
  ['equation', 'Ecuación numerada'], ['equation*', 'Ecuación sin número'], ['align', 'Ecuaciones alineadas'], ['align*', 'Alineadas sin número'],
  ['gather', 'Ecuaciones centradas'], ['cases', 'Definición por casos'], ['pmatrix', 'Matriz ( )'], ['bmatrix', 'Matriz [ ]'],
  ['figure', 'Figura flotante'], ['table', 'Tabla flotante'], ['tabular', 'Tabla'], ['tabularx', 'Tabla de ancho fijo'], ['longtable', 'Tabla multipágina'],
  ['itemize', 'Lista con viñetas'], ['enumerate', 'Lista numerada'], ['description', 'Lista descriptiva'], ['center', 'Centrado'],
  ['minipage', 'Minipágina'], ['subfigure', 'Subfigura'], ['lstlisting', 'Código'], ['tikzpicture', 'Dibujo TikZ'], ['axis', 'Gráfico pgfplots'],
  ['recuadro', 'Recuadro de datos (plantilla)'], ['nota', 'Nota destacada (plantilla)'], ['nomenclatura', 'Tabla de símbolos (plantilla)'],
  ['ejercicio', 'Enunciado (plantilla TP)'], ['solucion', 'Resolución (plantilla TP)'], ['quote', 'Cita textual'], ['verbatim', 'Texto literal'], ['abstract', 'Resumen'],
];

function envSnippet(env) {
  const body = {
    figure: '[H]\n\t\\centering\n\t\\includegraphics[width=${1:0.8}\\textwidth]{${2}}\n\t\\caption{${3}}\n\t\\label{fig:${4}}\n',
    table: '[H]\n\t\\centering\n\t\\caption{${1}}\n\t\\label{tab:${2}}\n\t\\begin{tabular}{${3:l c}}\n\t\t\\toprule\n\t\t${4} \\\\\\\\\n\t\t\\midrule\n\t\t\\bottomrule\n\t\\end{tabular}\n',
    tabular: '{${1:l c}}\n\t${2}\n',
    tabularx: '{\\textwidth}{${1:X l}}\n\t${2}\n',
    itemize: '\n\t\\item ${1}\n', enumerate: '\n\t\\item ${1}\n', description: '\n\t\\item[${1}] ${2}\n',
    minipage: '{${1:0.48}\\textwidth}\n\t${2}\n', subfigure: '{${1:0.48}\\textwidth}\n\t\\centering\n\t${2}\n',
    lstlisting: '[language=${1:Python}]\n${2}\n',
    axis: '[xlabel={${1}}, ylabel={${2}}]\n\t\\addplot {${3:x}};\n',
    recuadro: '[${1:Datos}]\n\t${2}\n', nota: '[${1:Nota}]\n\t${2}\n',
  }[env];
  if (body !== undefined) return `\\begin{${env}}${body}\\end{${env}}`;
  return `\\begin{${env}}\n\t\${1}\n\\end{${env}}`;
}

// ------------------------------------------------------------------ Clase principal
export class Editor {
  constructor(container, { getFiles, onChange, onCursor, onSave, onCompile, onPasteImage }) {
    this.getFiles = getFiles; // () => Map<path, file>
    this.onChange = onChange;
    this.onCursor = onCursor;
    this.onPasteImage = onPasteImage;
    this.sessions = new Map(); // path → EditSession
    this.path = null;
    this.markers = [];
    this.silent = false;

    const ed = ace.edit(container, {
      theme: 'ace/theme/aerotex_dark',
      mode: 'ace/mode/latex',
      fontSize: 14,
      fontFamily: 'JetBrains Mono, ui-monospace, monospace',
      showPrintMargin: false,
      wrap: true,
      indentedSoftWrap: false,
      tabSize: 2,
      useSoftTabs: true,
      highlightActiveLine: true,
      displayIndentGuides: true,
      scrollPastEnd: 0.5,
      enableBasicAutocompletion: true,
      enableLiveAutocompletion: true,
      enableSnippets: true,
      liveAutocompletionDelay: 80,
      liveAutocompletionThreshold: 1,
      animatedScroll: false,
      fixedWidthGutter: true,
      cursorStyle: 'smooth',
      copyWithEmptySelection: true,
    });
    this.ace = ed;
    ed.setOption('scrollPastEnd', 0.5);
    ed.renderer.setPadding(10);
    ed.renderer.setScrollMargin(8, 8, 0, 0);

    // Completador contextual propio. Los fragmentos (fig, tab, eq, ali, item, enum,
    // sec, code, plot) se expanden escribiendo su nombre y presionando Tab: no se
    // ofrecen mientras se escribe para que Enter nunca inserte uno por accidente.
    langTools.setCompleters([this.#latexCompleter()]);

    ed.commands.addCommand({ name: 'saveCompile', bindKey: { win: 'Ctrl-S', mac: 'Command-S' }, exec: () => onSave && onSave() });
    ed.commands.addCommand({ name: 'compileEnter', bindKey: { win: 'Ctrl-Enter', mac: 'Command-Enter' }, exec: () => onCompile && onCompile() });
    ed.commands.addCommand({ name: 'bold', bindKey: { win: 'Ctrl-B', mac: 'Command-B' }, exec: () => this.wrap('\\textbf{', '}') });
    ed.commands.addCommand({ name: 'italic', bindKey: { win: 'Ctrl-I', mac: 'Command-I' }, exec: () => this.wrap('\\emph{', '}') });

    ed.on('change', () => { if (!this.silent && this.path) this.onChange && this.onChange(this.path, ed.getValue()); });
    ed.on('changeSelection', () => { // se emite para la sesión activa, aun después de cambiar de archivo
      const c = ed.getCursorPosition();
      this.onCursor && this.onCursor(c.row + 1, c.column + 1);
    });

    // Pegar imágenes desde el portapapeles (capturas de pantalla)
    container.addEventListener('paste', (e) => {
      const items = e.clipboardData ? [...e.clipboardData.items] : [];
      const img = items.find(it => it.kind === 'file' && it.type.startsWith('image/'));
      if (img && this.onPasteImage) {
        e.preventDefault();
        e.stopPropagation();
        this.onPasteImage(img.getAsFile());
      }
    }, true);
  }

  setTheme(dark) { this.ace.setTheme(`ace/theme/aerotex_${dark ? 'dark' : 'light'}`); }
  setFontSize(px) { this.ace.setFontSize(px); }
  setWrap(on) { for (const s of this.sessions.values()) s.setUseWrapMode(on); this.wrapMode = on; }
  setKeyboard(mode) { this.ace.setKeyboardHandler(mode === 'vim' ? 'ace/keyboard/vim' : null); }
  focus() { this.ace.focus(); }
  resize() { this.ace.resize(); }

  /** Abre (o reutiliza) la sesión de un archivo de texto */
  open(path, content) {
    let s = this.sessions.get(path);
    if (!s) {
      s = ace.createEditSession(content, modeFor(path));
      s.setUseWrapMode(this.wrapMode !== false);
      s.setTabSize(2);
      s.setUseSoftTabs(true);
      this.sessions.set(path, s);
    }
    this.path = path;
    this.silent = true;
    this.ace.setSession(s);
    this.silent = false;
    this.#refreshMarkers();
    const c = this.ace.getCursorPosition();
    this.onCursor && this.onCursor(c.row + 1, c.column + 1);
  }

  /** Reemplaza el contenido de una sesión abierta (p. ej. tras importar) */
  setContent(path, content) {
    const s = this.sessions.get(path);
    if (s && s.getValue() !== content) { this.silent = true; s.setValue(content); this.silent = false; }
  }

  renameSession(from, to) {
    const s = this.sessions.get(from);
    if (!s) return;
    this.sessions.delete(from);
    this.sessions.set(to, s);
    s.setMode(modeFor(to));
    if (this.path === from) this.path = to;
  }

  closeSession(path) {
    this.sessions.delete(path);
    if (this.path === path) this.path = null;
  }

  getValue(path) {
    const s = this.sessions.get(path);
    return s ? s.getValue() : null;
  }

  gotoLine(line, col = 0, { flash = true } = {}) {
    const ed = this.ace;
    ed.scrollToLine(Math.max(0, line - 1), true, false, () => {});
    ed.gotoLine(line, col, false);
    if (flash) {
      const s = ed.session;
      const id = s.addMarker(new Range(line - 1, 0, line - 1, 1), 'ace-jump-line', 'fullLine');
      setTimeout(() => s.removeMarker(id), 1700);
    }
    ed.focus();
  }

  // ------------------------------------------------------------ Problemas
  /** problems: [{level, file, line, message}] — se muestran en la sesión del archivo correspondiente */
  setProblems(problems) {
    this.problems = problems || [];
    this.#refreshMarkers();
  }

  #refreshMarkers() {
    for (const [s, id] of this.markers) s.removeMarker(id);
    this.markers = [];
    for (const [path, s] of this.sessions) {
      const list = (this.problems || []).filter(p => p.file === path && p.line);
      s.setAnnotations(list.map(p => ({
        row: p.line - 1, column: 0, text: p.message + (p.hint ? '\n→ ' + p.hint : ''),
        type: p.level === 'error' ? 'error' : p.level === 'warning' ? 'warning' : 'info'
      })));
      for (const p of list) {
        if (p.level === 'info') continue;
        const id = s.addMarker(new Range(p.line - 1, 0, p.line - 1, 1), p.level === 'error' ? 'ace-err-line' : 'ace-warn-line', 'fullLine');
        this.markers.push([s, id]);
      }
    }
  }

  // ------------------------------------------------------------ Inserción
  insertSnippet(text) {
    snippetManager.insertSnippet(this.ace, text);
    this.ace.focus();
  }

  wrap(before, after, placeholder = '') {
    const ed = this.ace;
    const sel = ed.getSelectedText();
    if (sel) {
      ed.insert(before + sel + after);
    } else {
      snippetManager.insertSnippet(ed, before.replace(/\$/g, '\\$') + '${1:' + placeholder + '}' + after.replace(/\$/g, '\\$'));
    }
    ed.focus();
  }

  toggleComment() { this.ace.execCommand('togglecomment'); this.ace.focus(); }
  openSearch(replace = false) { this.ace.execCommand(replace ? 'replace' : 'find'); }

  /** Acción de la barra de herramientas */
  toolbar(cmd, anchor) {
    const ed = this.ace;
    switch (cmd) {
      case 'bold': return this.wrap('\\textbf{', '}', 'texto');
      case 'italic': return this.wrap('\\emph{', '}', 'texto');
      case 'comment': return this.toggleComment();
      case 'search': return this.openSearch();
      case 'unit': return this.insertSnippet('\\qty{${1:9.81}}{${2:\\meter\\per\\second\\squared}}');
      case 'figure': return this.#insertBlock(this.#figureSnippet());
      case 'table': return this.#insertBlock('\\begin{table}[H]\n\t\\centering\n\t\\caption{${1:Descripción de la tabla.}}\n\t\\label{tab:${2:etiqueta}}\n\t\\begin{tabular}{${3:l S[table-format=3.2] l}}\n\t\t\\toprule\n\t\t{${4:Magnitud}} & {${5:Valor}} & {${6:Unidad}} \\\\\\\\\n\t\t\\midrule\n\t\tVelocidad & 50.00 & \\unit{\\meter\\per\\second} \\\\\\\\\n\t\t\\bottomrule\n\t\\end{tabular}\n\\end{table}');
      case 'code': return this.#insertBlock('\\begin{lstlisting}[language=${1:Python}, caption={${2:Descripción del código.}}]\n${3:print("Hola")}\n\\end{lstlisting}');
      case 'ref': return this.#refMenu(anchor);
      case 'cite': return this.#citeMenu(anchor);
      case 'section': return openMenu(anchor, [
        { label: 'Sección', kbd: '\\section', onClick: () => this.wrap('\\section{', '}', 'Título') },
        { label: 'Subsección', kbd: '\\subsection', onClick: () => this.wrap('\\subsection{', '}', 'Título') },
        { label: 'Subsubsección', kbd: '\\subsubsection', onClick: () => this.wrap('\\subsubsection{', '}', 'Título') },
        { label: 'Párrafo', kbd: '\\paragraph', onClick: () => this.wrap('\\paragraph{', '}', 'Título') },
        'sep',
        { label: 'Sección sin número', kbd: '\\section*', onClick: () => this.wrap('\\section*{', '}', 'Título') },
      ]);
      case 'list': return openMenu(anchor, [
        { label: 'Lista con viñetas', kbd: 'itemize', onClick: () => this.#insertBlock('\\begin{itemize}\n\t\\item ${1}\n\t\\item ${2}\n\\end{itemize}') },
        { label: 'Lista numerada', kbd: 'enumerate', onClick: () => this.#insertBlock('\\begin{enumerate}\n\t\\item ${1}\n\t\\item ${2}\n\\end{enumerate}') },
        { label: 'Lista descriptiva', kbd: 'description', onClick: () => this.#insertBlock('\\begin{description}\n\t\\item[${1:Término}] ${2:Definición}\n\\end{description}') },
      ]);
      case 'math': return openMenu(anchor, [
        { label: 'Fórmula en línea', kbd: '$ … $', onClick: () => this.wrap('$', '$', 'x^2') },
        { label: 'Ecuación numerada', kbd: 'equation', onClick: () => this.#insertBlock('\\begin{equation}\n\t${1:F = m\\,a}\n\t\\label{eq:${2:etiqueta}}\n\\end{equation}') },
        { label: 'Ecuaciones alineadas', kbd: 'align', onClick: () => this.#insertBlock('\\begin{align}\n\t${1:a} &= ${2:b} \\\\\\\\\n\t${3:c} &= ${4:d}\n\\end{align}') },
        { label: 'Ecuación sin número', kbd: '\\[ … \\]', onClick: () => this.#insertBlock('\\[\n\t${1}\n\\]') },
        'sep',
        { label: 'Fracción', kbd: '\\frac', onClick: () => this.insertSnippet('\\frac{${1}}{${2}}') },
        { label: 'Derivada parcial', kbd: '\\frac{\\partial}', onClick: () => this.insertSnippet('\\frac{\\partial ${1:u}}{\\partial ${2:x}}') },
        { label: 'Integral definida', kbd: '\\int', onClick: () => this.insertSnippet('\\int_{${1:a}}^{${2:b}} ${3:f(x)} \\dif ${4:x}') },
        { label: 'Sumatoria', kbd: '\\sum', onClick: () => this.insertSnippet('\\sum_{${1:i=1}}^{${2:n}} ${3}') },
        { label: 'Matriz', kbd: 'bmatrix', onClick: () => this.insertSnippet('\\begin{bmatrix}\n\t${1:a} & ${2:b} \\\\\\\\\n\t${3:c} & ${4:d}\n\\end{bmatrix}') },
        { label: 'Casos', kbd: 'cases', onClick: () => this.insertSnippet('\\begin{cases}\n\t${1:a} & \\text{si } ${2:x>0} \\\\\\\\\n\t${3:b} & \\text{si no}\n\\end{cases}') },
        { label: 'Resultado recuadrado', kbd: '\\resultado', onClick: () => this.insertSnippet('\\resultado{${1:x = 1}}') },
      ]);
      case 'symbols': return this.#symbolMenu(anchor);
    }
    void ed;
  }

  #figureSnippet() {
    const imgs = [...this.getFiles().keys()].filter(p => IMAGE_EXTENSIONS.has(ext(p)) && ext(p) !== 'svg');
    const def = imgs[0] || 'figuras/archivo.png';
    return '\\begin{figure}[H]\n\t\\centering\n\t\\includegraphics[width=${1:0.8}\\textwidth]{${2:' + def + '}}\n\t\\caption{${3:Descripción de la figura.}}\n\t\\label{fig:${4:etiqueta}}\n\\end{figure}';
  }

  /** Inserta un bloque en una línea propia */
  #insertBlock(snippet) {
    if (!snippet) return false;
    const ed = this.ace;
    const pos = ed.getCursorPosition();
    const line = ed.session.getLine(pos.row);
    // Ace ya aplica la sangría de la línea actual a cada salto del fragmento
    let text = snippet;
    if (line.trim().length) {
      if (pos.column < line.length) ed.navigateLineEnd();
      text = '\n' + text;
    }
    snippetManager.insertSnippet(ed, text);
    ed.focus();
    return true;
  }

  #refMenu(anchor) {
    const labels = collectLabels(this.getFiles());
    if (!labels.length) return this.insertSnippet('\\cref{${1:etiqueta}}');
    openMenu(anchor, [{ header: 'INSERTAR REFERENCIA (\\cref)' }, ...labels.slice(0, 40).map(l => ({
      label: l.key, sub: `${l.file}:${l.line}`, onClick: () => { this.ace.insert('\\cref{' + l.key + '}'); this.ace.focus(); }
    }))]);
  }

  #citeMenu(anchor) {
    const entries = collectBibEntries(this.getFiles());
    if (!entries.length) return this.insertSnippet('\\cite{${1:clave}}');
    openMenu(anchor, [{ header: 'INSERTAR CITA (\\cite)' }, ...entries.slice(0, 40).map(b => ({
      label: b.key, sub: [b.author, b.year, b.title].filter(Boolean).join(' · ').slice(0, 70),
      onClick: () => { this.ace.insert('\\cite{' + b.key + '}'); this.ace.focus(); }
    }))]);
  }

  #symbolMenu(anchor) {
    const groups = [
      ['GRIEGAS', [['α', 'alpha'], ['β', 'beta'], ['γ', 'gamma'], ['δ', 'delta'], ['ε', 'varepsilon'], ['ζ', 'zeta'], ['η', 'eta'], ['θ', 'theta'],
        ['κ', 'kappa'], ['λ', 'lambda'], ['μ', 'mu'], ['ν', 'nu'], ['ξ', 'xi'], ['π', 'pi'], ['ρ', 'rho'], ['σ', 'sigma'],
        ['τ', 'tau'], ['φ', 'varphi'], ['χ', 'chi'], ['ψ', 'psi'], ['ω', 'omega'], ['Γ', 'Gamma'], ['Δ', 'Delta'], ['Θ', 'Theta'],
        ['Λ', 'Lambda'], ['Π', 'Pi'], ['Σ', 'Sigma'], ['Φ', 'Phi'], ['Ψ', 'Psi'], ['Ω', 'Omega']]],
      ['OPERADORES Y RELACIONES', [['∂', 'partial'], ['∇', 'nabla'], ['∞', 'infty'], ['·', 'cdot'], ['×', 'times'], ['±', 'pm'], ['≈', 'approx'], ['≡', 'equiv'],
        ['≤', 'leq'], ['≥', 'geq'], ['≠', 'neq'], ['∝', 'propto'], ['→', 'rightarrow'], ['⇒', 'Rightarrow'], ['⇔', 'Leftrightarrow'], ['∫', 'int'],
        ['∮', 'oint'], ['∑', 'sum'], ['∏', 'prod'], ['√', 'sqrt{}'], ['∈', 'in'], ['∀', 'forall'], ['∃', 'exists'], ['∘', 'circ']]],
    ];
    const items = [];
    for (const [title, syms] of groups) {
      items.push({ element: h('div', { class: 'menu-label' }, title) });
      for (const [glyph, name] of syms) {
        items.push({ element: h('button', {
          class: 'sym', title: '\\' + name,
          onclick: () => { closeMenu(); this.ace.insert('\\' + name + (name.endsWith('}') ? '' : ' ')); this.ace.focus(); }
        }, glyph) });
      }
    }
    openMenu(anchor, items, { className: 'grid' });
  }

  // ------------------------------------------------------------ Autocompletado
  #latexCompleter() {
    const self = this;
    return {
      id: 'aerotex-latex',
      identifierRegexps: [/[a-zA-Z0-9_:\-\\@*./]/],
      triggerCharacters: ['\\', '{'],
      getCompletions(editor, session, pos, prefix, callback) {
        if (!/latex/.test(session.$modeId)) return callback(null, []);
        const line = session.getLine(pos.row).slice(0, pos.column);
        const files = self.getFiles();
        let m;
        // \ref{…}, \cref{…}, \eqref{…}
        if ((m = line.match(/\\(?:[cC]ref|ref|eqref|autoref|pageref|nameref|vref)\{([^}]*)$/))) {
          return callback(null, collectLabels(files).map(l => ({
            caption: l.key, value: l.key, meta: l.file.split('/').pop() + ':' + l.line, score: 1000
          })));
        }
        // \cite{…} (también \parencite, \textcite, \citep …)
        if ((m = line.match(/\\(?:cite|citep|citet|parencite|textcite|autocite|footcite|nocite)\*?(?:\[[^\]]*\])*\{([^}]*,)?\s*([^,}]*)$/))) {
          return callback(null, collectBibEntries(files).map(b => ({
            caption: b.key, value: b.key, meta: [b.author.split(',')[0], b.year].filter(Boolean).join(' '),
            docText: [b.author, b.title, b.year].filter(Boolean).join('\n'), score: 1000
          })));
        }
        // \begin{…}
        if (/\\begin\{[^}]*$/.test(line)) {
          return callback(null, ENVS.map(([env, desc]) => ({
            caption: env, value: env, meta: desc, score: 900, env,
            completer: { insertMatch: (ed, data) => self.#insertEnv(ed, data.env) }
          })));
        }
        // \end{…}: cerrar el entorno abierto más cercano
        if (/\\end\{[^}]*$/.test(line)) {
          const before = session.getLines(0, pos.row).join('\n') + '\n' + line;
          const stack = [];
          for (const mm of before.matchAll(/\\(begin|end)\{([^}]+)\}/g)) {
            if (mm[1] === 'begin') stack.push(mm[2]); else stack.pop();
          }
          return callback(null, stack.reverse().slice(0, 5).map((env, i) => ({ caption: env, value: env, meta: 'cerrar', score: 1000 - i })));
        }
        // Rutas: \includegraphics, \input, \lstinputlisting, \addbibresource
        if ((m = line.match(/\\(includegraphics|input|include|lstinputlisting|addbibresource|bibliography)(?:\[[^\]]*\])?\{([^}]*)$/))) {
          const kind = m[1];
          const paths = [...files.keys()].filter(p => {
            const e = ext(p);
            if (kind === 'includegraphics') return IMAGE_EXTENSIONS.has(e) && e !== 'svg';
            if (kind === 'input' || kind === 'include') return e === 'tex';
            if (kind === 'addbibresource' || kind === 'bibliography') return e === 'bib';
            return files.get(p).kind === 'text';
          });
          return callback(null, paths.map(p => ({
            caption: p, value: (kind === 'input' || kind === 'include') ? p.replace(/\.tex$/, '') : (kind === 'bibliography' ? p.replace(/\.bib$/, '') : p),
            meta: 'archivo', score: 900
          })));
        }
        // Comandos: \sec… (el prefijo incluye la barra)
        if (prefix.startsWith('\\')) {
          return callback(null, CMDS.map(([name, snip, desc]) => ({
            caption: '\\' + name, snippet: snip, meta: desc, score: 500
          })));
        }
        return callback(null, []);
      }
    };
  }

  #insertEnv(ed, env) {
    const s = ed.session;
    const pos = ed.getCursorPosition();
    const line = s.getLine(pos.row);
    const before = line.slice(0, pos.column);
    const m = before.match(/\\begin\{[^}]*$/);
    if (!m) return;
    const startCol = pos.column - m[0].length;
    let endCol = pos.column;
    // Quitar el resto del nombre y la llave de cierre autoinsertada
    const rest = line.slice(pos.column).match(/^[^}\s]*\}?/);
    if (rest) endCol += rest[0].length;
    s.remove(new Range(pos.row, startCol, pos.row, endCol));
    ed.moveCursorTo(pos.row, startCol);
    snippetManager.insertSnippet(ed, envSnippet(env));
  }
}
