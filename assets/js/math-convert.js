// =========================================================================
//  math-convert.js — ecuaciones y símbolos hacia LaTeX.
//
//  · OMML (ecuaciones de Microsoft Word: Word las copia al portapapeles
//    dentro de comentarios <!--[if gte msEquation 12]> … <![endif]-->).
//  · MathML (páginas web, Wikipedia, LibreOffice, Word con la opción
//    «Copiar MathML como texto sin formato»). Si trae la anotación TeX
//    original, se usa tal cual.
//  · Caracteres Unicode sueltos (α, ≤, ², ∞…) en modo texto o matemático.
// =========================================================================

// ------------------------------------------------------------------ Símbolos
const GREEK = {
  'α': '\\alpha', 'β': '\\beta', 'γ': '\\gamma', 'δ': '\\delta', 'ε': '\\varepsilon', 'ϵ': '\\epsilon',
  'ζ': '\\zeta', 'η': '\\eta', 'θ': '\\theta', 'ϑ': '\\vartheta', 'ι': '\\iota', 'κ': '\\kappa',
  'λ': '\\lambda', 'μ': '\\mu', 'µ': '\\mu', 'ν': '\\nu', 'ξ': '\\xi', 'ο': 'o', 'π': '\\pi', 'ϖ': '\\varpi',
  'ρ': '\\rho', 'ϱ': '\\varrho', 'σ': '\\sigma', 'ς': '\\varsigma', 'τ': '\\tau', 'υ': '\\upsilon',
  'φ': '\\varphi', 'ϕ': '\\phi', 'χ': '\\chi', 'ψ': '\\psi', 'ω': '\\omega',
  'Γ': '\\Gamma', 'Δ': '\\Delta', '∆': '\\Delta', 'Θ': '\\Theta', 'Λ': '\\Lambda', 'Ξ': '\\Xi', 'Π': '\\Pi',
  'Σ': '\\Sigma', 'Υ': '\\Upsilon', 'Φ': '\\Phi', 'Ψ': '\\Psi', 'Ω': '\\Omega', 'Ω': '\\Omega',
  'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I', 'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O',
  'Ρ': 'P', 'Τ': 'T', 'Χ': 'X',
};

/** Símbolos matemáticos (modo matemático). */
const MATH = {
  ...GREEK,
  '±': '\\pm', '∓': '\\mp', '×': '\\times', '⨯': '\\times', '÷': '\\div', '·': '\\cdot', '⋅': '\\cdot', '∙': '\\cdot',
  '∘': '\\circ', '−': '-', '‐': '-', '–': '-', '∗': '\\ast', '⋆': '\\star', '†': '\\dagger', '‡': '\\ddagger',
  '≤': '\\leq', '≥': '\\geq', '⩽': '\\leqslant', '⩾': '\\geqslant', '≦': '\\leqq', '≧': '\\geqq',
  '≠': '\\neq', '≈': '\\approx', '≃': '\\simeq', '≅': '\\cong', '≡': '\\equiv', '∼': '\\sim', '~': '\\sim',
  '∝': '\\propto', '≪': '\\ll', '≫': '\\gg', '≺': '\\prec', '≻': '\\succ', '≐': '\\doteq', '≜': '\\triangleq',
  '≔': '\\coloneqq', '∞': '\\infty', '∂': '\\partial', '∇': '\\nabla', '√': '\\surd',
  '∈': '\\in', '∉': '\\notin', '∋': '\\ni', '⊂': '\\subset', '⊃': '\\supset', '⊆': '\\subseteq', '⊇': '\\supseteq',
  '∪': '\\cup', '∩': '\\cap', '∅': '\\emptyset', '∀': '\\forall', '∃': '\\exists', '∄': '\\nexists',
  '¬': '\\neg', '∧': '\\wedge', '∨': '\\vee', '⊕': '\\oplus', '⊗': '\\otimes', '⊙': '\\odot', '⊥': '\\perp',
  '⟂': '\\perp', '∥': '\\parallel', '∠': '\\angle', '∡': '\\measuredangle', '°': '^{\\circ}', '′': "'", '″': "''", '‴': "'''",
  '→': '\\rightarrow', '←': '\\leftarrow', '↔': '\\leftrightarrow', '⇒': '\\Rightarrow', '⇐': '\\Leftarrow',
  '⇔': '\\Leftrightarrow', '↦': '\\mapsto', '↑': '\\uparrow', '↓': '\\downarrow', '⟶': '\\longrightarrow',
  '⟵': '\\longleftarrow', '⟹': '\\Longrightarrow', '⟺': '\\Longleftrightarrow', '⇌': '\\rightleftharpoons',
  '…': '\\ldots', '⋯': '\\cdots', '⋮': '\\vdots', '⋱': '\\ddots', 'ℏ': '\\hbar', 'ℓ': '\\ell',
  'ℜ': '\\Re', 'ℑ': '\\Im', 'ℵ': '\\aleph', 'ℝ': '\\mathbb{R}', 'ℕ': '\\mathbb{N}', 'ℤ': '\\mathbb{Z}',
  'ℚ': '\\mathbb{Q}', 'ℂ': '\\mathbb{C}', '⟨': '\\langle', '〈': '\\langle', '⟩': '\\rangle', '〉': '\\rangle',
  '‖': '\\|', '⌈': '\\lceil', '⌉': '\\rceil', '⌊': '\\lfloor', '⌋': '\\rfloor', '∴': '\\therefore',
  '∵': '\\because', '⊤': '\\top', '∖': '\\setminus', '∣': '\\mid', '∤': '\\nmid', '⊢': '\\vdash',
  '∑': '\\sum', '∏': '\\prod', '∐': '\\coprod', '∫': '\\int', '∬': '\\iint', '∭': '\\iiint', '∮': '\\oint',
  '⋃': '\\bigcup', '⋂': '\\bigcap', '⋁': '\\bigvee', '⋀': '\\bigwedge', '⨁': '\\bigoplus', '⨂': '\\bigotimes',
  'ⅆ': '\\mathrm{d}', 'ⅇ': '\\mathrm{e}', 'ⅈ': '\\mathrm{i}', 'ⅉ': '\\mathrm{j}', '✓': '\\checkmark', '□': '\\square',
  '■': '\\blacksquare', '△': '\\triangle', '▽': '\\triangledown', '∎': '\\blacksquare', '‰': '\\text{\\textperthousand}',
  '\u2061': '', '\u2062': '', '\u2063': '', '\u2064': '+', '\u200b': '', '\u00a0': '~', '\u2009': '\\,', '\u200a': '\\,',
  '\u2005': '\\:', '\u2004': '\\;', '\u2002': '\\ ', '\u2003': '\\quad', '\u205f': '\\:', '\u202f': '\\,',
  '{': '\\{', '}': '\\}', '#': '\\#', '%': '\\%', '$': '\\$', '&': '\\&', '_': '\\_', '\\': '\\backslash',
};

/** Comandos que necesitan el paquete amssymb. */
const AMSSYMB = /\\(mathbb|leqslant|geqslant|leqq|geqq|therefore|because|nexists|measuredangle|checkmark|square|blacksquare|triangledown|varpropto|lesssim|gtrsim|rightleftharpoons)\b/;

const SUPERSCRIPTS = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-', '⁼': '=', '⁽': '(', '⁾': ')', 'ⁿ': 'n', 'ⁱ': 'i' };
const SUBSCRIPTS = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', '₊': '+', '₋': '-', '₌': '=', '₍': '(', '₎': ')', 'ₐ': 'a', 'ₑ': 'e', 'ₒ': 'o', 'ₓ': 'x', 'ᵢ': 'i', 'ⱼ': 'j', 'ₖ': 'k', 'ₗ': 'l', 'ₘ': 'm', 'ₙ': 'n', 'ₚ': 'p', 'ₛ': 's', 'ₜ': 't' };

/**
 * Caracteres que pdfLaTeX no imprime en modo texto (con utf8 + T1) y su reemplazo.
 * Los acentos, ñ, ¿¡, °, ±, ×, µ, ², ³, €, comillas y rayas se dejan tal cual.
 */
const TEXT = {
  '\u00a0': '~', '\u2009': '\\,', '\u202f': '\\,', '\u200a': '\\,', '\u2002': ' ', '\u2003': ' ', '\u2004': ' ',
  '\u2005': ' ', '\u2006': ' ', '\u2007': ' ', '\u2008': ' ', '\u205f': ' ', '\u3000': ' ', '\t': ' ',
  '\u200b': '', '\u200c': '', '\u200d': '', '\ufeff': '', '\u00ad': '', '\u2060': '', '\u2061': '', '\u2062': '', '\u2063': '',
  'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬀ': 'ff', 'ﬃ': 'ffi', 'ﬄ': 'ffl', '•': '\\textbullet{}', '◦': '\\textopenbullet{}',
  '…': '\\ldots{}', '−': '\\textminus{}', '‐': '-', '‑': '-', '‒': '--', '―': '---', '√': '\\textsurd{}',
  '′': '$\\prime$', '″': '$\\prime\\prime$', '✓': '$\\checkmark$', '✔': '$\\checkmark$', '☐': '$\\square$',
  '☑': '$\\boxtimes$', '☒': '$\\boxtimes$', '■': '$\\blacksquare$', '□': '$\\square$', '▪': '$\\blacksquare$',
  '→': '$\\rightarrow$', '←': '$\\leftarrow$', '↔': '$\\leftrightarrow$', '⇒': '$\\Rightarrow$', '⇐': '$\\Leftarrow$',
  '⇔': '$\\Leftrightarrow$', '↑': '$\\uparrow$', '↓': '$\\downarrow$', '➔': '$\\rightarrow$', '➜': '$\\rightarrow$',
  '≤': '$\\leq$', '≥': '$\\geq$', '≠': '$\\neq$', '≈': '$\\approx$', '≅': '$\\cong$', '≡': '$\\equiv$', '∼': '$\\sim$',
  '∝': '$\\propto$', '≪': '$\\ll$', '≫': '$\\gg$', '∞': '$\\infty$', '∂': '$\\partial$', '∇': '$\\nabla$',
  '∑': '$\\sum$', '∏': '$\\prod$', '∫': '$\\int$', '∮': '$\\oint$', '∈': '$\\in$', '∉': '$\\notin$', '∀': '$\\forall$',
  '∃': '$\\exists$', '∅': '$\\emptyset$', '∪': '$\\cup$', '∩': '$\\cap$', '⊂': '$\\subset$', '⊆': '$\\subseteq$',
  '⋅': '$\\cdot$', '∙': '$\\cdot$', '∘': '$\\circ$', '⊥': '$\\perp$', '∥': '$\\parallel$', '∠': '$\\angle$',
  '∓': '$\\mp$', '∗': '$\\ast$', 'ℓ': '$\\ell$', 'ℏ': '$\\hbar$', 'ℝ': '$\\mathbb{R}$', '⟨': '$\\langle$', '⟩': '$\\rangle$',
  'ⅆ': 'd', 'ⅇ': 'e',
};
for (const [ch, cmd] of Object.entries(GREEK)) if (!/^[A-Za-z]$/.test(cmd)) TEXT[ch] = `$${cmd}$`;
delete TEXT['µ']; // el signo micro sí lo imprime pdfLaTeX (\textmu)

/** Fuente Symbol de Word: letras latinas que en pantalla se ven como griegas. */
const SYMBOL_FONT = {
  a: 'α', b: 'β', c: 'χ', d: 'δ', e: 'ε', f: 'φ', g: 'γ', h: 'η', i: 'ι', j: 'ϕ', k: 'κ', l: 'λ', m: 'μ', n: 'ν',
  o: 'ο', p: 'π', q: 'θ', r: 'ρ', s: 'σ', t: 'τ', u: 'υ', v: 'ϖ', w: 'ω', x: 'ξ', y: 'ψ', z: 'ζ',
  A: 'Α', B: 'Β', C: 'Χ', D: 'Δ', E: 'Ε', F: 'Φ', G: 'Γ', H: 'Η', I: 'Ι', J: 'ϑ', K: 'Κ', L: 'Λ', M: 'Μ', N: 'Ν',
  O: 'Ο', P: 'Π', Q: 'Θ', R: 'Ρ', S: 'Σ', T: 'Τ', U: 'Υ', V: 'ς', W: 'Ω', X: 'Ξ', Y: 'Ψ', Z: 'Ζ',
  '\u00a2': '′', '\u00a3': '≤', '\u00a5': '∞', '\u00ab': '↔', '\u00ac': '←', '\u00ae': '→', '\u00b0': '°', '\u00b1': '±',
  '\u00b2': '″', '\u00b3': '≥', '\u00b4': '×', '\u00b5': '∝', '\u00b6': '∂', '\u00b7': '•', '\u00b8': '÷', '\u00b9': '≠',
  '\u00ba': '≡', '\u00bb': '≈', '\u00bc': '…', '\u00c6': '∅', '\u00c7': '∩', '\u00c8': '∪', '\u00ce': '∈', '\u00cf': '∉',
  '\u00d1': '∇', '\u00d6': '√', '\u00d7': '⋅', '\u00d8': '¬', '\u00d9': '∧', '\u00da': '∨', '\u00db': '⇔', '\u00dc': '⇐',
  '\u00de': '⇒', '\u00e5': '∑', '\u00f2': '∫', '\u00f0': '', '\u00a7': '♣',
};

/** Convierte un carácter de la fuente Symbol (o de su zona privada U+F0xx) al Unicode real. */
export function fromSymbolFont(text) {
  return [...text].map((ch) => {
    let c = ch;
    const code = ch.codePointAt(0);
    if (code >= 0xf020 && code <= 0xf0ff) c = String.fromCharCode(code - 0xf000);
    return SYMBOL_FONT[c] ?? c;
  }).join('');
}

/** Letras matemáticas Unicode (𝑥, 𝐅, 𝛼…) → letras comunes. Devuelve {ch, bold}. */
function plainMathLetter(ch) {
  const code = ch.codePointAt(0);
  if ((code >= 0x1d400 && code <= 0x1d7ff) || code === 0x210e) {
    const bold = (code >= 0x1d400 && code <= 0x1d433) || (code >= 0x1d468 && code <= 0x1d49b) || (code >= 0x1d6a8 && code <= 0x1d6e1) || (code >= 0x1d7ce && code <= 0x1d7d7);
    return { ch: ch.normalize('NFKC'), bold };
  }
  return { ch, bold: false };
}

/** Texto común → LaTeX en modo matemático, carácter por carácter. */
export function mathText(text, { align = false } = {}) {
  let out = '';
  for (const raw of text) {
    const { ch, bold } = plainMathLetter(raw);
    let t;
    if (align && ch === '&') t = '&';
    else if (SUPERSCRIPTS[ch]) t = `^{${SUPERSCRIPTS[ch]}}`;
    else if (SUBSCRIPTS[ch]) t = `_{${SUBSCRIPTS[ch]}}`;
    else if (MATH[ch] !== undefined) t = MATH[ch];
    else if (ch === '^') t = '\\hat{}';
    else t = ch;
    if (bold && t) t = `\\mathbf{${t}}`;
    // Un comando seguido de una letra necesita un espacio: \alpha x
    if (/\\[A-Za-z]+$/.test(out) && /^[A-Za-z]/.test(t)) out += ' ';
    out += t;
  }
  return out;
}

/** Comandos de amssymb usados en un fragmento matemático. */
export function needsAmssymb(latex) { return AMSSYMB.test(latex); }

/** Unicode en modo texto: reemplazos seguros para pdfLaTeX (o null si se deja igual). */
export function textChar(ch) {
  if (TEXT[ch] !== undefined) return TEXT[ch];
  if (SUPERSCRIPTS[ch] && !'¹²³'.includes(ch)) return `\\textsuperscript{${SUPERSCRIPTS[ch]}}`;
  if (SUBSCRIPTS[ch]) return `\\textsubscript{${SUBSCRIPTS[ch]}}`;
  const code = ch.codePointAt(0);
  if ((code >= 0x1d400 && code <= 0x1d7ff) || code === 0x210e) {
    const { ch: p } = plainMathLetter(ch);
    return MATH[p] && MATH[p].startsWith('\\') ? `$${MATH[p]}$` : `$${p}$`;
  }
  if (code >= 0xe000 && code <= 0xf8ff) return ''; // zona privada (viñetas de Wingdings, etc.)
  return null;
}

// ------------------------------------------------------------------ Utilidades
const FUNCS = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'coth',
  'log', 'ln', 'lg', 'exp', 'lim', 'liminf', 'limsup', 'max', 'min', 'sup', 'inf', 'det', 'dim', 'ker', 'deg', 'gcd', 'arg', 'Pr', 'hom']);
const BIG_OPS = /^\\(sum|prod|coprod|int|iint|iiint|oint|bigcup|bigcap|bigvee|bigwedge|bigoplus|bigotimes|lim|liminf|limsup|max|min|sup|inf|det|gcd|Pr)$/;

const NARY = { '∑': '\\sum', '∏': '\\prod', '∐': '\\coprod', '∫': '\\int', '∬': '\\iint', '∭': '\\iiint', '∮': '\\oint',
  '∯': '\\oint', '∰': '\\oint', '⋃': '\\bigcup', '⋂': '\\bigcap', '⋁': '\\bigvee', '⋀': '\\bigwedge', '⨁': '\\bigoplus', '⨂': '\\bigotimes', '⨀': '\\bigodot' };

const ACCENTS = {
  '\u0302': 'hat', '^': 'hat', 'ˆ': 'hat', '\u0303': 'tilde', '~': 'tilde', '˜': 'tilde', '\u0304': 'bar', '\u0305': 'bar',
  '¯': 'bar', '‾': 'bar', '\u0307': 'dot', '˙': 'dot', '.': 'dot', '\u0308': 'ddot', '¨': 'ddot', '\u20db': 'dddot',
  '\u20d7': 'vec', '→': 'vec', '\u20d6': 'overleftarrow', '←': 'overleftarrow', '\u20e1': 'overleftrightarrow', '↔': 'overleftrightarrow',
  '\u030c': 'check', 'ˇ': 'check', '\u0301': 'acute', '´': 'acute', '\u0300': 'grave', '`': 'grave', '\u0306': 'breve', '˘': 'breve',
  '\u030a': 'mathring', '˚': 'mathring',
};
const WIDE = { hat: 'widehat', tilde: 'widetilde', bar: 'overline', vec: 'overrightarrow' };

function accent(kind, body) {
  const single = /^(\\[A-Za-z]+|[A-Za-z0-9])$/.test(body.trim());
  const cmd = single ? kind : (WIDE[kind] || kind);
  return `\\${cmd}{${body}}`;
}

const DELIMS = { '(': '(', ')': ')', '[': '[', ']': ']', '{': '\\{', '}': '\\}', '|': '|', '‖': '\\|', '⟨': '\\langle', '〈': '\\langle',
  '⟩': '\\rangle', '〉': '\\rangle', '⌈': '\\lceil', '⌉': '\\rceil', '⌊': '\\lfloor', '⌋': '\\rfloor', '/': '/', '': '.' };
const delim = (ch) => DELIMS[ch] ?? mathText(ch);

/** Encierra entre llaves si hace falta para usarlo como base de un exponente. */
function base(s) {
  s = s.trim();
  if (/^([A-Za-z0-9]|\\[A-Za-z]+)$/.test(s)) return s;
  if (/^\\(mathrm|mathbf|boldsymbol|mathbb|mathcal|operatorname|hat|bar|vec|tilde|dot|ddot|overline|widehat|widetilde)\{[^{}]*\}$/.test(s)) return s;
  if (/^\\left/.test(s) && balancedOuter(s)) return s;
  if (/^\([^()]*\)$/.test(s) || /^\[[^[\]]*\]$/.test(s)) return s;
  return `{${s}}`;
}
function balancedOuter(s) {
  // ¿El primer \left cierra recién al final del fragmento?
  let depth = 0;
  const re = /\\(left|right)/g;
  let m;
  while ((m = re.exec(s))) {
    depth += m[1] === 'left' ? 1 : -1;
    if (depth === 0) return /^(\\[A-Za-z]+|\\.|.)$/.test(s.slice(re.lastIndex));
  }
  return false;
}
const script = (s) => { s = s.trim(); return /^[A-Za-z0-9]$|^\\[A-Za-z]+$/.test(s) ? s : `{${s}}`; };
const needsLeftRight = (s) => /\\(frac|dfrac|sum|prod|int|iint|oint|begin|sqrt|binom|genfrac|underset|overset|underbrace|overbrace)|\^\{[^}]*\\frac/.test(s);

function fence(open, close, inner) {
  const o = delim(open), c = delim(close);
  if (needsLeftRight(inner) || o === '.' || c === '.') return `\\left${o} ${inner} \\right${c}`;
  return `${o}${inner}${c}`;
}

function tidy(s) {
  return s.replace(/[ \t]{2,}/g, ' ').replace(/\{\s+/g, '{').replace(/\s+\}/g, '}').trim();
}

// ------------------------------------------------------------------ OMML (Word)
const tagOf = (el) => (el.nodeName || '').toLowerCase();
const mTag = (el) => tagOf(el).replace(/^m:/, '');
const isM = (el) => tagOf(el).startsWith('m:');
const kids = (el) => [...el.children];
const isPr = (el) => /pr$/.test(tagOf(el));

function find(el, name) {
  // Busca el primer descendiente directo (atravesando envoltorios HTML como <i> o <span>)
  for (const c of kids(el)) {
    if (isM(c) && mTag(c) === name) return c;
    if (!isM(c) && !isPr(c)) { const r = find(c, name); if (r) return r; }
  }
  return null;
}
function findAll(el, name) {
  const out = [];
  for (const c of kids(el)) {
    if (isM(c) && mTag(c) === name) out.push(c);
    else if (!isM(c) && !isPr(c)) out.push(...findAll(c, name));
  }
  return out;
}
function prop(el, prName, key) {
  const pr = find(el, prName);
  if (!pr) return null;
  const k = [...pr.getElementsByTagName('*')].find(x => tagOf(x) === 'm:' + key.toLowerCase());
  if (!k) return null;
  const v = k.getAttribute('m:val');
  return v == null ? '' : v;
}
const isOn = (v) => v != null && !['0', 'off', 'false'].includes(String(v).toLowerCase());

function ommlSeq(el, ctx) {
  let out = '';
  for (const c of el.childNodes) {
    if (c.nodeType === 3) { // texto suelto (Word a veces lo deja fuera de <m:t>)
      if (ctx.inRun) out += c.data;
      continue;
    }
    if (c.nodeType !== 1 || isPr(c)) continue;
    const part = omml(c, ctx);
    if (/\\[A-Za-z]+$/.test(out) && /^[A-Za-z]/.test(part)) out += ' ';
    out += part;
  }
  return out;
}

function ommlRun(el, ctx) {
  const rpr = find(el, 'rpr');
  let text = '';
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) text += c.data;
      else if (c.nodeType === 1 && !isPr(c)) walk(c);
    }
  };
  walk(el);
  text = text.replace(/[\r\n]+/g, '');
  if (!text) return '';
  const sty = rpr ? [...rpr.getElementsByTagName('*')].find(x => tagOf(x) === 'm:sty')?.getAttribute('m:val') : null;
  const nor = rpr && [...rpr.getElementsByTagName('*')].some(x => tagOf(x) === 'm:nor');
  if (nor) return `\\text{${text.replace(/[\\{}$&#%_^~]/g, (c) => ({ '\\': '\\textbackslash{}', '^': '\\textasciicircum{}', '~': '\\textasciitilde{}' }[c] || '\\' + c))}}`;
  if (sty === 'p' || sty === 'b') {
    const t = text.trim();
    if (FUNCS.has(t)) return `\\${t} `;
    if (/^[A-Za-z]{2,}$/.test(t)) return ctx.inFname ? `\\operatorname{${t}}` : `\\mathrm{${t}}`;
    if (sty === 'b') return `\\mathbf{${mathText(text)}}`;
    if (/^[A-Za-z]$/.test(t)) return `\\mathrm{${t}}`;
  }
  if (ctx.inFname && FUNCS.has(text.trim())) return `\\${text.trim()} `;
  return mathText(text, { align: ctx.align });
}

function omml(el, ctx = {}) {
  const t = mTag(el);
  if (!isM(el)) return ommlSeq(el, ctx); // envoltorios HTML (<i>, <span>, <b>)
  const part = (name, c = ctx) => { const e = find(el, name); return e ? tidy(ommlSeq(e, c)) : ''; };
  switch (t) {
    case 'r': return ommlRun(el, ctx);
    case 't': return mathText(el.textContent, { align: ctx.align });
    case 'f': {
      const type = prop(el, 'fpr', 'type') || 'bar';
      const num = part('num'), den = part('den');
      if (type === 'lin') return `${base(num)}/${base(den)}`;
      if (type === 'noBar' || type === 'nobar') return `\\genfrac{}{}{0pt}{}{${num}}{${den}}`;
      return `\\frac{${num}}{${den}}`;
    }
    case 'ssup': return `${base(part('e'))}^${script(part('sup'))}`;
    case 'ssub': return `${base(part('e'))}_${script(part('sub'))}`;
    case 'ssubsup': return `${base(part('e'))}_${script(part('sub'))}^${script(part('sup'))}`;
    case 'spre': return `{}_${script(part('sub'))}^${script(part('sup'))}${base(part('e'))}`;
    case 'rad': {
      const deg = isOn(prop(el, 'radpr', 'degHide')) ? '' : part('deg');
      return deg ? `\\sqrt[${deg}]{${part('e')}}` : `\\sqrt{${part('e')}}`;
    }
    case 'nary': {
      const chr = prop(el, 'narypr', 'chr');
      const op = NARY[chr ?? '∫'] || mathText(chr || '∫');
      const sub = isOn(prop(el, 'narypr', 'subHide')) ? '' : part('sub');
      const sup = isOn(prop(el, 'narypr', 'supHide')) ? '' : part('sup');
      return `${op}${sub ? '_' + script(sub) : ''}${sup ? '^' + script(sup) : ''} ${part('e')}`;
    }
    case 'd': {
      const beg = prop(el, 'dpr', 'begChr') ?? '(';
      const end = prop(el, 'dpr', 'endChr') ?? ')';
      const sep = prop(el, 'dpr', 'sepChr') ?? '|';
      const es = findAll(el, 'e');
      // Matriz entre delimitadores → pmatrix / bmatrix / vmatrix…
      if (es.length === 1) {
        const only = kids(es[0]).filter(c => !isPr(c));
        const inner = only.length === 1 ? only[0] : null;
        if (inner && isM(inner) && mTag(inner) === 'm') {
          const env = { '()': 'pmatrix', '[]': 'bmatrix', '{}': 'Bmatrix', '||': 'vmatrix', '‖‖': 'Vmatrix' }[beg + end];
          if (env) return matrix(inner, ctx, env);
        }
        if (inner && isM(inner) && mTag(inner) === 'eqarr' && beg === '{' && !end) {
          return `\\begin{cases} ${findAll(inner, 'e').map(e => tidy(ommlSeq(e, { ...ctx, align: true }))).join(' \\\\ ')} \\end{cases}`;
        }
        if (inner && isM(inner) && mTag(inner) === 'f' && (prop(inner, 'fpr', 'type') || '').toLowerCase() === 'nobar' && beg === '(' && end === ')') {
          return `\\binom{${tidy(ommlSeq(find(inner, 'num'), ctx))}}{${tidy(ommlSeq(find(inner, 'den'), ctx))}}`;
        }
      }
      const inner = es.map(e => tidy(ommlSeq(e, ctx))).join(sep === '|' ? ' \\mid ' : ` ${mathText(sep)} `);
      return fence(beg, end, inner);
    }
    case 'func': {
      const name = find(el, 'fname');
      const fn = name ? tidy(ommlSeq(name, { ...ctx, inFname: true })) : '';
      return `${fn} ${part('e')}`.replace(/\s+/g, ' ');
    }
    case 'limlow': {
      const b = part('e'), lim = part('lim');
      if (BIG_OPS.test(b.trim()) || /^\\underbrace/.test(b.trim())) return `${b.trim()}_${script(lim)}`;
      return `\\underset{${lim}}{${b}}`;
    }
    case 'limupp': {
      const b = part('e'), lim = part('lim');
      if (BIG_OPS.test(b.trim()) || /^\\overbrace/.test(b.trim())) return `${b.trim()}^${script(lim)}`;
      return `\\overset{${lim}}{${b}}`;
    }
    case 'acc': {
      const chr = prop(el, 'accpr', 'chr') ?? '\u0302';
      return accent(ACCENTS[chr] || 'hat', part('e'));
    }
    case 'bar': return (prop(el, 'barpr', 'pos') || 'bot') === 'top' ? `\\overline{${part('e')}}` : `\\underline{${part('e')}}`;
    case 'groupchr': {
      const chr = prop(el, 'groupchrpr', 'chr') ?? '⏟';
      const pos = prop(el, 'groupchrpr', 'pos') || 'bot';
      if (chr === '⏟' || chr === '︸') return `\\underbrace{${part('e')}}`;
      if (chr === '⏞' || chr === '︷') return `\\overbrace{${part('e')}}`;
      return pos === 'top' ? `\\overset{${mathText(chr)}}{${part('e')}}` : `\\underset{${mathText(chr)}}{${part('e')}}`;
    }
    case 'borderbox': return `\\boxed{${part('e')}}`;
    case 'box': return part('e');
    case 'phant': return `\\phantom{${part('e')}}`;
    case 'm': return matrix(el, ctx, 'matrix');
    case 'eqarr': {
      const rows = findAll(el, 'e').map(e => tidy(ommlSeq(e, { ...ctx, align: true })));
      const env = rows.some(r => r.includes('&')) ? 'aligned' : 'gathered';
      return `\\begin{${env}} ${rows.join(' \\\\ ')} \\end{${env}}`;
    }
    case 'omath': case 'omathpara': case 'e': case 'num': case 'den': case 'sub': case 'sup': case 'deg': case 'lim': case 'fname':
    default:
      return ommlSeq(el, ctx);
  }
}

function matrix(el, ctx, env) {
  const rows = findAll(el, 'mr').map(r => findAll(r, 'e').map(e => tidy(ommlSeq(e, ctx))).join(' & '));
  return `\\begin{${env}} ${rows.join(' \\\\ ')} \\end{${env}}`;
}

/** Quita la numeración manual de Word ("#(1)") al final de una ecuación. */
function stripManualNumber(s) {
  return s.replace(/\s*\\#\s*(\\left)?\(\s*[\w.]+\s*(\\right)?\)\s*$/, '').trim();
}

/**
 * Convierte el contenido de un comentario <!--[if gte msEquation 12]>…<![endif]-->.
 * Devuelve [{latex, display}] (vacío si no se reconoce).
 */
export function ommlCommentToLatex(commentData) {
  let src = String(commentData).replace(/^\s*\[if[^\]]*\]>/i, '').replace(/<!\[endif\]\s*$/i, '');
  if (!/<m:oMath/i.test(src)) return [];
  // Las etiquetas autocerradas (<m:type m:val="lin"/>) confunden al analizador HTML
  src = src.replace(/<((?:m|w|o|v):[\w-]+)([^<>]*?)\/>/gi, '<$1$2></$1>');
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${src}</body>`, 'text/html');
  return ommlFromNode(doc.body);
}

/** Recorre un nodo con ecuaciones OMML ya analizadas. */
export function ommlFromNode(root) {
  const out = [];
  const visit = (n) => {
    for (const c of [...n.children]) {
      const t = tagOf(c);
      if (t === 'm:omathpara') {
        const maths = findAll(c, 'omath');
        const lines = (maths.length ? maths : [c]).map(m => stripManualNumber(tidy(omml(m, {})))).filter(Boolean);
        if (lines.length) out.push({ latex: lines.join(' \\\\ '), display: true, lines });
      } else if (t === 'm:omath') {
        const s = stripManualNumber(tidy(omml(c, {})));
        if (s) out.push({ latex: s, display: false, lines: [s] });
      } else visit(c);
    }
  };
  visit(root);
  return out;
}

// ------------------------------------------------------------------ MathML
const mlTag = (el) => (el.localName || el.nodeName || '').toLowerCase().replace(/^m(ml)?:/, '');

function mlKids(el) { return [...el.children].filter(c => !['annotation', 'annotation-xml'].includes(mlTag(c))); }

function mlSeq(el, ctx) {
  const ks = mlKids(el);
  // ( tabla ) → pmatrix
  if (ks.length === 3 && mlTag(ks[0]) === 'mo' && mlTag(ks[1]) === 'mtable' && mlTag(ks[2]) === 'mo') {
    const env = { '()': 'pmatrix', '[]': 'bmatrix', '{}': 'Bmatrix', '||': 'vmatrix', '‖‖': 'Vmatrix' }[ks[0].textContent.trim() + ks[2].textContent.trim()];
    if (env) return mlTable(ks[1], ctx, env);
  }
  if (ks.length >= 2 && mlTag(ks[0]) === 'mo' && ks[0].textContent.trim() === '{' && mlTag(ks[1]) === 'mtable' && (ks.length === 2 || !ks[2].textContent.trim())) {
    return mlTable(ks[1], ctx, 'cases');
  }
  let out = '';
  for (const c of ks) {
    const part = mathml(c, ctx);
    if (/\\[A-Za-z]+$/.test(out) && /^[A-Za-z]/.test(part)) out += ' ';
    out += part;
  }
  return out;
}

function mlTable(el, ctx, env) {
  const rows = [...el.children].filter(r => ['mtr', 'mlabeledtr'].includes(mlTag(r))).map(r => {
    const cells = [...r.children].filter(c => mlTag(c) === 'mtd');
    if (mlTag(r) === 'mlabeledtr') cells.shift();
    return cells.map(c => tidy(mlSeq(c, ctx))).join(' & ');
  });
  return `\\begin{${env}} ${rows.join(' \\\\ ')} \\end{${env}}`;
}

function mlOpText(el) {
  const t = el.textContent.trim();
  return t;
}
const isOperatorLike = (el) => {
  const tg = mlTag(el);
  const t = el.textContent.trim();
  return (tg === 'mo' && /^[∑∏∐∫∬∭∮⋃⋂⋁⋀⨁⨂]$/.test(t)) || ((tg === 'mi' || tg === 'mo') && FUNCS.has(t));
};

function mathml(el, ctx = {}) {
  const t = mlTag(el);
  const k = mlKids(el);
  switch (t) {
    case 'math': case 'mrow': case 'mstyle': case 'mpadded': case 'merror': case 'mtd': case 'none':
      return mlSeq(el, ctx);
    case 'semantics': {
      const tex = [...el.children].find(c => mlTag(c) === 'annotation' && /tex/i.test(c.getAttribute('encoding') || ''));
      if (tex && tex.textContent.trim()) return tex.textContent.trim().replace(/^\{\\displaystyle\s*([\s\S]*)\}$/, '$1').replace(/^\\displaystyle\s*/, '').trim();
      return k.length ? mathml(k[0], ctx) : '';
    }
    case 'mi': {
      const txt = el.textContent.trim();
      const variant = el.getAttribute('mathvariant') || '';
      if (FUNCS.has(txt)) return `\\${txt} `;
      if ([...txt].length > 1) return /^[A-Za-z]+$/.test(txt) ? `\\mathrm{${txt}}` : mathText(txt);
      let s = mathText(txt);
      if (variant === 'normal' && /^[A-Za-z]$/.test(txt)) s = `\\mathrm{${txt}}`;
      else if (variant.includes('bold')) s = /^[A-Za-z0-9]$/.test(txt) ? `\\mathbf{${s}}` : `\\boldsymbol{${s}}`;
      else if (variant === 'double-struck') s = `\\mathbb{${txt}}`;
      else if (variant === 'script') s = `\\mathcal{${txt}}`;
      return s;
    }
    case 'mn': return mathText(el.textContent.trim());
    case 'mo': {
      const txt = mlOpText(el);
      if (FUNCS.has(txt)) return `\\${txt} `;
      if (txt === '\u2061' || txt === '\u2062' || txt === '\u2063') return '';
      return mathText(txt);
    }
    case 'mtext': {
      const txt = el.textContent;
      if (!txt.trim()) return '\\ ';
      return `\\text{${txt.replace(/[\\{}$&#%_^~]/g, (c) => ({ '\\': '\\textbackslash{}', '^': '\\textasciicircum{}', '~': '\\textasciitilde{}' }[c] || '\\' + c))}}`;
    }
    case 'ms': return `\\text{"${el.textContent}"}`;
    case 'mspace': {
      const w = parseFloat(el.getAttribute('width') || '0');
      return w >= 1.8 ? '\\qquad ' : w >= 0.9 ? '\\quad ' : w > 0.3 ? '\\; ' : '\\, ';
    }
    case 'msup': return `${base(mathml(k[0] || el, ctx))}^${script(k[1] ? mathml(k[1], ctx) : '')}`;
    case 'msub': return `${base(mathml(k[0] || el, ctx))}_${script(k[1] ? mathml(k[1], ctx) : '')}`;
    case 'msubsup': return `${base(mathml(k[0], ctx))}_${script(mathml(k[1], ctx))}^${script(mathml(k[2], ctx))}`;
    case 'mfrac': {
      const a = tidy(mathml(k[0], ctx)), b = tidy(mathml(k[1], ctx));
      const lt = el.getAttribute('linethickness');
      if (el.getAttribute('bevelled') === 'true') return `${base(a)}/${base(b)}`;
      if (lt != null && parseFloat(lt) === 0) return `\\genfrac{}{}{0pt}{}{${a}}{${b}}`;
      return `\\frac{${a}}{${b}}`;
    }
    case 'msqrt': return `\\sqrt{${tidy(mlSeq(el, ctx))}}`;
    case 'mroot': return `\\sqrt[${tidy(mathml(k[1], ctx))}]{${tidy(mathml(k[0], ctx))}}`;
    case 'mfenced': {
      const open = el.getAttribute('open') ?? '(', close = el.getAttribute('close') ?? ')';
      const seps = (el.getAttribute('separators') ?? ',').replace(/\s/g, '') || '';
      const parts = k.map(c => tidy(mathml(c, ctx)));
      let inner = '';
      parts.forEach((p, i) => { inner += (i ? (seps[Math.min(i - 1, seps.length - 1)] || '') + ' ' : '') + p; });
      if (k.length === 1 && mlTag(k[0]) === 'mtable') {
        const env = { '()': 'pmatrix', '[]': 'bmatrix', '{}': 'Bmatrix', '||': 'vmatrix' }[open + close];
        if (env) return mlTable(k[0], ctx, env);
      }
      return fence(open, close, inner);
    }
    case 'mtable': return mlTable(el, ctx, 'matrix');
    case 'munder': case 'mover': case 'munderover': {
      const b = k[0];
      const bs = tidy(mathml(b, ctx));
      const under = t !== 'mover' ? tidy(mathml(k[1], ctx)) : '';
      const over = t === 'mover' ? tidy(mathml(k[1], ctx)) : t === 'munderover' ? tidy(mathml(k[2], ctx)) : '';
      if (isOperatorLike(b) || BIG_OPS.test(bs)) return `${bs}${under ? '_' + script(under) : ''}${over ? '^' + script(over) : ''} `;
      if (t === 'mover') {
        const ch = k[1]?.textContent.trim();
        if (ACCENTS[ch]) return accent(ACCENTS[ch], bs);
        if (ch === '⏞' || ch === '︷') return `\\overbrace{${bs}}`;
        return `\\overset{${over}}{${bs}}`;
      }
      if (t === 'munder') {
        const ch = k[1]?.textContent.trim();
        if (ch === '_' || ch === '‾' || ch === '¯') return `\\underline{${bs}}`;
        if (ch === '⏟' || ch === '︸') return `\\underbrace{${bs}}`;
        return `\\underset{${under}}{${bs}}`;
      }
      return `\\underset{${under}}{\\overset{${over}}{${bs}}}`;
    }
    case 'menclose': {
      const n = el.getAttribute('notation') || 'longdiv';
      const inner = tidy(mlSeq(el, ctx));
      return /box|roundedbox|circle/.test(n) ? `\\boxed{${inner}}` : inner;
    }
    case 'mphantom': return `\\phantom{${tidy(mlSeq(el, ctx))}}`;
    case 'mmultiscripts': {
      const parts = k.map(c => mathml(c, ctx));
      return `${base(parts[0])}${parts[1] ? '_' + script(parts[1]) : ''}${parts[2] ? '^' + script(parts[2]) : ''}`;
    }
    case 'annotation': case 'annotation-xml': return '';
    default: return mlSeq(el, ctx);
  }
}

/** MathML (elemento <math> o <mml:math>) → {latex, display}. */
export function mathmlToLatex(el) {
  const display = (el.getAttribute('display') || '') === 'block' || (el.getAttribute('mode') || '') === 'display';
  return { latex: tidy(mathml(el, {})), display };
}

/** Texto con MathML (por ejemplo, Word con la opción de copiar MathML) → elementos <math>. */
export function parseMathmlString(text) {
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${text}</body>`, 'text/html');
  return [...doc.body.querySelectorAll('*')].filter(e => mlTag(e) === 'math');
}
