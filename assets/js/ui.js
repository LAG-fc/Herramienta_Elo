// =========================================================================
//  ui.js — utilidades de interfaz: creación de nodos, íconos, menús,
//  modales, avisos (toasts) y separadores arrastrables.
// =========================================================================

/** Crea un elemento: h('div', {class: 'x', onclick: fn}, 'texto', otroNodo) */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Ícono del sprite definido en index.html */
export function icon(name, cls = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', ('i ' + cls).trim());
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function formatBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}

export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.cancel = () => clearTimeout(t);
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  return d;
}

// ------------------------------------------------------------------ Toasts
export function toast(message, { type = 'info', timeout = 4500, action = null } = {}) {
  const host = document.getElementById('toasts');
  const iconName = { error: 'error', warn: 'alert', ok: 'check', info: 'info' }[type] || 'info';
  const body = h('div', { class: 'body' });
  if (message instanceof Node) body.append(message); else body.textContent = message;
  const el = h('div', { class: `toast ${type}`, role: type === 'error' ? 'alert' : 'status' }, icon(iconName), body);
  if (action) {
    el.append(h('button', { class: 'act', onclick: () => { action.onClick(); close(); } }, action.label));
  }
  const x = h('button', { class: 'x', title: 'Cerrar', onclick: () => close() }, icon('x'));
  el.append(x);
  host.append(el);
  let timer = timeout ? setTimeout(close, timeout) : null;
  el.addEventListener('mouseenter', () => clearTimeout(timer));
  el.addEventListener('mouseleave', () => { if (timeout) timer = setTimeout(close, 2000); });
  function close() {
    clearTimeout(timer);
    el.classList.add('hide');
    setTimeout(() => el.remove(), 220);
  }
  return close;
}

// ------------------------------------------------------------------ Menús
let openMenuEl = null;
export function closeMenu() {
  if (openMenuEl) { openMenuEl.remove(); openMenuEl = null; }
}

/**
 * Abre un menú contextual.
 * items: [{label, icon, onClick, kbd, danger, checked, disabled, sub} | 'sep' | {header: 'TÍTULO'}]
 * pos: elemento ancla o {x, y}
 */
export function openMenu(pos, items, { className = '' } = {}) {
  closeMenu();
  const menu = h('div', { class: 'menu ' + className, role: 'menu' });
  const buttons = [];
  for (const it of items) {
    if (!it) continue;
    if (it === 'sep') { menu.append(h('div', { class: 'menu-sep' })); continue; }
    if (it.header) { menu.append(h('div', { class: 'menu-label' }, it.header)); continue; }
    if (it.element) { menu.append(it.element); continue; }
    const btn = h('button', {
      class: 'menu-item' + (it.danger ? ' danger' : '') + (it.checked ? ' checked' : ''),
      role: 'menuitem', disabled: it.disabled,
      onclick: (e) => { e.stopPropagation(); closeMenu(); it.onClick && it.onClick(); }
    });
    if (it.checked !== undefined) btn.append(icon('check', 'check'));
    else if (it.icon) btn.append(icon(it.icon));
    const grow = h('span', { class: 'grow' }, h('span', {}, it.label));
    if (it.sub) grow.append(h('span', { class: 'sub' }, it.sub));
    btn.append(grow);
    if (it.kbd) btn.append(h('span', { class: 'k' }, it.kbd));
    menu.append(btn);
    buttons.push(btn);
  }
  document.body.append(menu);
  // Posicionamiento dentro de la ventana
  const r = pos instanceof Element ? pos.getBoundingClientRect() : { left: pos.x, bottom: pos.y, top: pos.y, right: pos.x };
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  let x = r.left, y = r.bottom + 4;
  if (x + mw > innerWidth - 8) x = Math.max(8, (pos instanceof Element ? r.right : innerWidth) - mw - (pos instanceof Element ? 0 : 8));
  if (y + mh > innerHeight - 8) y = Math.max(8, r.top - mh - 4);
  menu.style.left = x + 'px';
  menu.style.top = y + 'px';
  openMenuEl = menu;
  // Navegación con teclado
  let idx = -1;
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      idx = (idx + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
      buttons[idx].focus();
    } else if (e.key === 'Escape') closeMenu();
  });
  return menu;
}

document.addEventListener('mousedown', (e) => {
  if (openMenuEl && !openMenuEl.contains(e.target)) closeMenu();
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
window.addEventListener('blur', closeMenu);
window.addEventListener('resize', closeMenu);

// ------------------------------------------------------------------ Modales
/**
 * modal({title, tag, body, actions:[{label, primary, danger, value}], wide, onOpen})
 * Devuelve una promesa con el `value` de la acción elegida (o null si se cierra).
 */
export function modal({ title, tag = '', body, actions = [{ label: 'Cerrar', value: null }], wide = false, onOpen, dismissable = true }) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const backdrop = h('div', { class: 'modal-backdrop' });
    const box = h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
    const head = h('div', { class: 'modal-head' }, h('h2', {}, title));
    if (tag) head.append(h('span', { class: 'tag' }, tag));
    if (dismissable) head.append(h('button', { class: 'icon-btn sm', title: 'Cerrar (Esc)', onclick: () => done(null) }, icon('x')));
    const bodyEl = h('div', { class: 'modal-body' });
    if (typeof body === 'string') bodyEl.innerHTML = body; else if (body) bodyEl.append(body);
    const foot = h('div', { class: 'modal-foot' });
    const ctx = { close: (v) => done(v), body: bodyEl, box };
    for (const a of actions) {
      foot.append(h('button', {
        class: 'btn' + (a.primary ? ' primary' : '') + (a.danger ? ' danger' : ''),
        onclick: async () => {
          if (a.validate && !(await a.validate(ctx))) return;
          done(typeof a.getValue === 'function' ? a.getValue(ctx) : a.value);
        }
      }, a.label));
    }
    box.append(head, bodyEl);
    if (actions.length) box.append(foot);
    backdrop.append(box);
    document.body.append(backdrop);
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop && dismissable) done(null); });
    const onKey = (e) => {
      if (e.key === 'Escape' && dismissable) { e.stopPropagation(); done(null); }
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') {
        const primary = actions.find(a => a.primary);
        if (primary) {
          e.preventDefault();
          const idx = actions.indexOf(primary);
          foot.children[idx].click();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    function done(v) {
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      if (prevFocus && prevFocus.focus) prevFocus.focus();
      resolve(v);
    }
    if (onOpen) onOpen(ctx);
    const first = bodyEl.querySelector('input, select, textarea, button');
    if (first) setTimeout(() => { first.focus(); if (first.select && first.type === 'text') first.select(); }, 30);
  });
}

export async function promptText(title, label, value = '', { help = '', okLabel = 'Aceptar', validate } = {}) {
  const input = h('input', { type: 'text', value, spellcheck: 'false', autocomplete: 'off' });
  const err = h('div', { class: 'help', style: { color: 'var(--err)' } });
  const body = h('div', { class: 'field' }, h('label', {}, label), input, help ? h('div', { class: 'help' }, help) : null, err);
  return modal({
    title, body,
    actions: [
      { label: 'Cancelar', value: null },
      {
        label: okLabel, primary: true,
        validate: () => {
          const msg = validate ? validate(input.value.trim()) : (input.value.trim() ? '' : 'Completá este campo.');
          err.textContent = msg || '';
          return !msg;
        },
        getValue: () => input.value.trim()
      }
    ]
  });
}

export function confirmDialog(title, message, { okLabel = 'Aceptar', danger = false } = {}) {
  const body = h('p', { class: 'help-p', style: { margin: 0, color: 'var(--fg)' } });
  body.textContent = message;
  return modal({ title, body, actions: [{ label: 'Cancelar', value: false }, { label: okLabel, primary: !danger, danger, value: true }] });
}

// ------------------------------------------------------------------ Arrastre
/** Separador arrastrable. axis: 'x' | 'y'. onMove(dx|dy, event) */
export function makeDraggable(handle, { axis = 'x', onStart, onMove, onEnd }) {
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    handle.classList.add('dragging');
    document.body.classList.add(axis === 'x' ? 'dragging-x' : 'dragging-y');
    const start = axis === 'x' ? e.clientX : e.clientY;
    const ctx = onStart ? onStart(e) : null;
    const move = (ev) => onMove(((axis === 'x' ? ev.clientX : ev.clientY) - start), ev, ctx);
    const up = (ev) => {
      handle.releasePointerCapture(e.pointerId);
      handle.classList.remove('dragging');
      document.body.classList.remove('dragging-x', 'dragging-y');
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      onEnd && onEnd(ev, ctx);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  });
}

/** Descarga un Blob con nombre de archivo */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
