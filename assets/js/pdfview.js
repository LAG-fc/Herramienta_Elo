// =========================================================================
//  pdfview.js — visor PDF basado en PDF.js: renderizado diferido por
//  página, alta resolución (HiDPI), capa de texto seleccionable, zoom,
//  y conservación de la posición entre compilaciones.
// =========================================================================
import * as pdfjsLib from '../../vendor/pdfjs/pdf.min.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs/pdf.worker.min.js', import.meta.url).href;

const ZOOM_STEPS = [0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];

export class PdfViewer {
  /**
   * @param {object} el { scroll, pages, pageInput, pageCount, zoomLabel }
   * @param {object} cb { onPageChange(n,total), onZoomChange(label), onTextDblClick(text, ev) }
   */
  constructor(el, cb = {}) {
    this.el = el;
    this.cb = cb;
    this.doc = null;
    this.loadingTask = null;
    this.pages = [];          // [{div, canvas, textDiv, page, viewport, rendered, renderTask}]
    this.zoomMode = 'page-width'; // 'page-width' | 'page-fit' | number
    this.scale = 1;
    this.current = 1;
    this.generation = 0;
    this.io = new IntersectionObserver((entries) => this.#onIntersect(entries), { root: el.scroll, rootMargin: '800px 0px' });
    this.ro = new ResizeObserver(() => {
      if (typeof this.zoomMode === 'string' && this.doc) this.#applyZoom(true);
    });
    this.ro.observe(el.scroll);
    el.scroll.addEventListener('scroll', () => this.#updateCurrent(), { passive: true });
    el.scroll.addEventListener('wheel', (e) => {
      if (!(e.ctrlKey || e.metaKey) || !this.doc) return;
      e.preventDefault();
      this.zoomBy(e.deltaY < 0 ? 1 : -1, e);
    }, { passive: false });
    el.pages.addEventListener('dblclick', (e) => {
      const span = e.target.closest('.textLayer span');
      if (!span || !this.cb.onTextDblClick) return;
      const sel = window.getSelection();
      const word = sel ? sel.toString().trim() : '';
      this.cb.onTextDblClick({ word, line: span.textContent, spanEl: span, pageDiv: span.closest('.pdf-page') });
    });
  }

  get pageCount() { return this.doc ? this.doc.numPages : 0; }

  /** Carga un PDF nuevo conservando zoom y posición relativa de lectura */
  async load(data) {
    const gen = ++this.generation;
    const scroller = this.el.scroll;
    const anchor = this.#readingAnchor();
    const task = pdfjsLib.getDocument({ data: data.slice(0), isEvalSupported: false, enableXfa: false });
    let doc;
    try {
      doc = await task.promise;
    } catch (err) { task.destroy(); throw err; }
    if (gen !== this.generation) { task.destroy(); return; }
    const pageProxies = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => doc.getPage(i + 1)));
    if (gen !== this.generation) { task.destroy(); return; }

    // Construir el nuevo árbol fuera de pantalla y reemplazar de una vez (sin parpadeo)
    const old = this.pages;
    const oldTask = this.loadingTask;
    this.loadingTask = task;
    this.doc = doc;
    this.pages = pageProxies.map((page, i) => {
      const div = document.createElement('div');
      div.className = 'pdf-page';
      div.dataset.page = String(i + 1);
      const canvas = document.createElement('canvas');
      const textDiv = document.createElement('div');
      textDiv.className = 'textLayer';
      const num = document.createElement('span');
      num.className = 'pnum';
      num.textContent = `${i + 1} / ${doc.numPages}`;
      div.append(canvas, textDiv, num);
      return { div, canvas, textDiv, page, viewport: null, rendered: 0, renderTask: null, textLayer: null };
    });
    this.#computeScale();
    const frag = document.createDocumentFragment();
    for (const p of this.pages) { this.#sizePage(p); frag.append(p.div); }
    // Pintar primero las páginas visibles en canvas nuevos antes de mostrar
    for (const o of old) { this.io.unobserve(o.div); if (o.renderTask) o.renderTask.cancel(); }
    this.el.pages.replaceChildren(frag);
    for (const p of this.pages) this.io.observe(p.div);
    this.#restoreAnchor(anchor);
    // Renderizar de inmediato las páginas visibles
    await Promise.all(this.#visiblePages().map(p => this.#render(p)));
    if (oldTask) oldTask.destroy();
    this.#updateCurrent(true);
    this.cb.onZoomChange && this.cb.onZoomChange(this.zoomLabel());
    void scroller;
  }

  clear() {
    this.generation++;
    for (const p of this.pages) { this.io.unobserve(p.div); if (p.renderTask) p.renderTask.cancel(); }
    this.pages = [];
    this.el.pages.replaceChildren();
    if (this.loadingTask) this.loadingTask.destroy();
    this.loadingTask = null;
    this.doc = null;
    this.cb.onPageChange && this.cb.onPageChange(0, 0);
  }

  // ------------------------------------------------------------ Zoom
  zoomLabel() {
    if (this.zoomMode === 'page-width') return 'Ancho';
    if (this.zoomMode === 'page-fit') return 'Página';
    return Math.round(this.scale * 100) + '%';
  }

  setZoom(mode) {
    this.zoomMode = mode;
    this.#applyZoom(false);
  }

  zoomBy(dir) {
    const cur = this.scale;
    let next;
    if (dir > 0) next = ZOOM_STEPS.find(z => z > cur + 0.001) || ZOOM_STEPS.at(-1);
    else next = [...ZOOM_STEPS].reverse().find(z => z < cur - 0.001) || ZOOM_STEPS[0];
    this.setZoom(next);
  }

  #computeScale() {
    if (!this.pages.length) return;
    const first = this.pages[0].page.getViewport({ scale: 1 });
    const sc = this.el.scroll;
    const availW = Math.max(120, sc.clientWidth - 30);
    const availH = Math.max(120, sc.clientHeight - 34);
    if (this.zoomMode === 'page-width') this.scale = Math.min(4, availW / first.width);
    else if (this.zoomMode === 'page-fit') this.scale = Math.min(availW / first.width, availH / first.height);
    else this.scale = this.zoomMode;
  }

  #applyZoom(fromResize) {
    if (!this.doc) { this.cb.onZoomChange && this.cb.onZoomChange(this.zoomLabel()); return; }
    const prev = this.scale;
    const anchor = this.#readingAnchor();
    this.#computeScale();
    if (fromResize && Math.abs(prev - this.scale) < 0.002) return;
    for (const p of this.pages) {
      if (p.renderTask) { p.renderTask.cancel(); p.renderTask = null; }
      p.rendered = 0;
      this.#sizePage(p);
    }
    this.#restoreAnchor(anchor);
    for (const p of this.#visiblePages()) this.#render(p);
    this.cb.onZoomChange && this.cb.onZoomChange(this.zoomLabel());
  }

  #sizePage(p) {
    p.viewport = p.page.getViewport({ scale: this.scale });
    p.div.style.width = Math.floor(p.viewport.width) + 'px';
    p.div.style.height = Math.floor(p.viewport.height) + 'px';
    p.div.style.setProperty('--scale-factor', this.scale);
    p.div.style.setProperty('--total-scale-factor', this.scale);
    p.div.style.setProperty('--scale-round-x', '1px');
    p.div.style.setProperty('--scale-round-y', '1px');
  }

  // ------------------------------------------------------------ Renderizado
  #onIntersect(entries) {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const p = this.pages.find(x => x.div === e.target);
      if (p) this.#render(p);
    }
  }

  #visiblePages() {
    const sc = this.el.scroll;
    const top = sc.scrollTop - 400, bottom = sc.scrollTop + sc.clientHeight + 400;
    return this.pages.filter(p => {
      const t = p.div.offsetTop, b = t + p.div.offsetHeight;
      return b >= top && t <= bottom;
    });
  }

  async #render(p) {
    if (p.rendered === this.scale || p.renderTask) return;
    const scale = this.scale;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const vp = p.page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width * dpr);
    canvas.height = Math.floor(vp.height * dpr);
    const ctx = canvas.getContext('2d', { alpha: false });
    const task = p.page.render({
      canvas, canvasContext: ctx, viewport: vp,
      transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null,
      annotationMode: pdfjsLib.AnnotationMode.DISABLE
    });
    p.renderTask = task;
    try {
      await task.promise;
    } catch (err) {
      p.renderTask = null;
      if (err && err.name === 'RenderingCancelledException') return;
      console.warn('[AeroTeX] Error al dibujar la página', err);
      return;
    }
    p.renderTask = null;
    if (scale !== this.scale) return; // el zoom cambió mientras se dibujaba
    p.canvas.replaceWith(canvas);
    p.canvas = canvas;
    p.rendered = scale;
    // Capa de texto (selección + doble clic para ir al código)
    try {
      if (p.textLayer) p.textLayer.cancel();
      const textDiv = document.createElement('div');
      textDiv.className = 'textLayer';
      const tl = new pdfjsLib.TextLayer({ textContentSource: p.page.streamTextContent(), container: textDiv, viewport: vp });
      p.textLayer = tl;
      await tl.render();
      const end = document.createElement('div');
      end.className = 'endOfContent';
      textDiv.append(end);
      p.textDiv.replaceWith(textDiv);
      p.textDiv = textDiv;
    } catch (err) { /* la capa de texto es opcional */ }
  }

  // ------------------------------------------------------------ Navegación
  #readingAnchor() {
    const sc = this.el.scroll;
    if (!this.pages.length) return null;
    const mid = sc.scrollTop + 40;
    for (const p of this.pages) {
      const t = p.div.offsetTop, hgt = p.div.offsetHeight;
      if (t + hgt >= mid) return { page: +p.div.dataset.page, frac: Math.max(0, (mid - t) / hgt), left: sc.scrollLeft };
    }
    return { page: this.pages.length, frac: 1, left: sc.scrollLeft };
  }

  #restoreAnchor(a) {
    if (!a || !this.pages.length) return;
    const p = this.pages[Math.min(a.page, this.pages.length) - 1];
    const sc = this.el.scroll;
    sc.scrollTop = p.div.offsetTop + a.frac * p.div.offsetHeight - 40;
    sc.scrollLeft = a.left;
  }

  goToPage(n) {
    if (!this.pages.length) return;
    n = Math.max(1, Math.min(this.pages.length, n | 0));
    const p = this.pages[n - 1];
    this.el.scroll.scrollTo({ top: p.div.offsetTop - 12, behavior: 'smooth' });
  }

  #updateCurrent(force = false) {
    if (!this.pages.length) return;
    const sc = this.el.scroll;
    const mid = sc.scrollTop + sc.clientHeight * 0.35;
    let cur = 1;
    for (const p of this.pages) { if (p.div.offsetTop <= mid) cur = +p.div.dataset.page; else break; }
    if (cur !== this.current || force) {
      this.current = cur;
      this.cb.onPageChange && this.cb.onPageChange(cur, this.pages.length);
    }
  }
}
