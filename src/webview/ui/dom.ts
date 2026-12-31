// Small DOM helpers for the editor UI.
import { svgIconElement } from '../render/icons';

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  el.append(...children);
  return el;
}

export interface IconButton {
  el: HTMLElement;
  set(state: { icon?: string; label?: string; pressed?: boolean; hidden?: boolean }): void;
}

/**
 * An Obsidian-style icon button. It never takes the focus from the editor on a
 * mouse click, but can be reached and operated with the keyboard.
 */
export function iconButton(opts: { icon: string; label: string; cls?: string; pressed?: boolean; onClick(e: MouseEvent | KeyboardEvent): void }): IconButton {
  const el = h('div', `clickable-icon${opts.cls ? ` ${opts.cls}` : ''}`);
  el.setAttribute('role', 'button');
  el.tabIndex = 0;
  let icon = '';
  const set: IconButton['set'] = (s) => {
    if (s.icon !== undefined && s.icon !== icon) {
      icon = s.icon;
      el.replaceChildren(svgIconElement(icon));
    }
    if (s.label !== undefined) {
      el.setAttribute('aria-label', s.label);
      el.title = s.label;
    }
    if (s.pressed !== undefined) {
      el.setAttribute('aria-pressed', String(s.pressed));
      el.classList.toggle('is-active', s.pressed);
    }
    if (s.hidden !== undefined) el.style.display = s.hidden ? 'none' : '';
  };
  set({ icon: opts.icon, label: opts.label, pressed: opts.pressed });
  el.addEventListener('mousedown', (e) => e.preventDefault());
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    opts.onClick(e);
  });
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    opts.onClick(e);
  });
  return { el, set };
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
