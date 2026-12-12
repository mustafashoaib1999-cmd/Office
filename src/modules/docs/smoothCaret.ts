import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

/**
 * Animated text cursor that glides between positions as you type or move, like modern desktop
 * word processors. Drawn as an absolutely positioned element inside the scrolling canvas (which
 * is not zoomed), so its position is plain screen geometry. The native caret is hidden only while
 * this caret is showing; whenever it cannot be placed (selection, composition, unfocused,
 * read-only, no canvas) the browser's own caret is used instead.
 */
class CaretView {
  private el: HTMLDivElement | null = null;
  private host: HTMLElement | null = null;
  private ro: ResizeObserver | null = null;
  private raf = 0;

  constructor(private view: EditorView) {
    this.schedule();
    view.dom.addEventListener('focus', this.schedule);
    view.dom.addEventListener('blur', this.schedule);
    view.dom.addEventListener('compositionstart', this.schedule);
    view.dom.addEventListener('compositionend', this.schedule);
    window.addEventListener('resize', this.schedule);
  }

  private ensureHost(): boolean {
    const host = this.view.dom.closest('.canvas') as HTMLElement | null;
    if (host === this.host && this.el) return !!host;
    this.el?.remove();
    this.ro?.disconnect();
    this.host = host;
    if (!host) return false;
    this.el = document.createElement('div');
    this.el.className = 'smooth-caret';
    this.el.setAttribute('aria-hidden', 'true');
    host.appendChild(this.el);
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(this.schedule);
      const page = this.view.dom.closest('.page');
      if (page) this.ro.observe(page);
    }
    return true;
  }

  schedule = () => {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => this.place());
  };

  private hide() {
    this.view.dom.classList.remove('has-smooth-caret');
    if (this.el) this.el.style.opacity = '0';
  }

  private place() {
    const { view } = this;
    const sel = view.state.selection;
    if (!this.ensureHost() || !this.el || !this.host) return;
    if (!view.hasFocus() || !sel.empty || !view.editable || view.composing) return this.hide();
    let c: { left: number; top: number; bottom: number };
    try {
      c = view.coordsAtPos(sel.head);
    } catch {
      return this.hide();
    }
    const h = this.host.getBoundingClientRect();
    const height = Math.max(8, c.bottom - c.top);
    const x = c.left - h.left + this.host.scrollLeft;
    const y = c.top - h.top + this.host.scrollTop;
    const el = this.el;
    // Jumps far away (clicks, page up/down) teleport; small moves glide.
    const prevX = Number(el.dataset.x ?? NaN);
    const prevY = Number(el.dataset.y ?? NaN);
    const far = !(Math.abs(prevX - x) < 400 && Math.abs(prevY - y) < 60);
    el.classList.toggle('teleport', far);
    el.dataset.x = String(x);
    el.dataset.y = String(y);
    el.style.transform = `translate(${x}px, ${y}px)`;
    el.style.height = `${height}px`;
    el.style.opacity = '1';
    // Restart the blink so the caret is solid while moving.
    el.classList.remove('blink');
    void el.offsetWidth;
    el.classList.add('blink');
    view.dom.classList.add('has-smooth-caret');
  }

  update() {
    this.schedule();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    const { dom } = this.view;
    dom.removeEventListener('focus', this.schedule);
    dom.removeEventListener('blur', this.schedule);
    dom.removeEventListener('compositionstart', this.schedule);
    dom.removeEventListener('compositionend', this.schedule);
    window.removeEventListener('resize', this.schedule);
    this.ro?.disconnect();
    this.el?.remove();
    dom.classList.remove('has-smooth-caret');
  }
}

export const SmoothCaret = Extension.create({
  name: 'smoothCaret',
  addProseMirrorPlugins() {
    return [new Plugin({ key: new PluginKey('smoothCaret'), view: (v) => new CaretView(v) })];
  },
});
