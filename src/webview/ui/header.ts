// Bar above the note: centred title and the view buttons. The menu and the
// appearance panel are opened by the app (see main.ts), which knows the state.
import type { EditorMode } from '../../shared/protocol';
import { t } from '../i18n';
import { h, iconButton } from './dom';
import { shortcutLabel } from './menu';

export interface HeaderState {
  title: string;
  mode: EditorMode;
  dark: boolean;
  outline: boolean;
}

export interface HeaderOptions extends HeaderState {
  onToggleColor(): void;
  onAppearance(anchor: HTMLElement, viaKeyboard: boolean): void;
  onToggleReading(): void;
  onToggleOutline(): void;
  onMenu(anchor: HTMLElement): void;
}

export interface HeaderHandle {
  el: HTMLElement;
  update(state: Partial<HeaderState>): void;
  /** False when the bar is too narrow for the light/dark and appearance buttons (the menu has them then). */
  showsLookButtons(): boolean;
  /** Button the appearance panel is attached to. */
  lookAnchor(): HTMLElement;
}

export function createHeader(opts: HeaderOptions): HeaderHandle {
  const state: HeaderState = { title: opts.title, mode: opts.mode, dark: opts.dark, outline: opts.outline };
  const titleEl = h('div', 'view-header-title');
  const color = iconButton({ icon: 'sun', label: '', cls: 'view-action imark-look-action', onClick: () => opts.onToggleColor() });
  const look = iconButton({
    icon: 'type',
    label: t('header.appearance'),
    cls: 'view-action imark-look-action',
    onClick: (e) => opts.onAppearance(look.el, e instanceof KeyboardEvent),
  });
  look.el.setAttribute('aria-haspopup', 'dialog');
  const mode = iconButton({ icon: 'book-open', label: '', cls: 'view-action mod-mode', onClick: () => opts.onToggleReading() });
  const outline = iconButton({ icon: 'list-tree', label: '', cls: 'view-action imark-outline-action', onClick: () => opts.onToggleOutline() });
  const more = iconButton({ icon: 'more-vertical', label: t('header.more'), cls: 'view-action', onClick: () => opts.onMenu(more.el) });
  more.el.setAttribute('aria-haspopup', 'menu');

  const el = h(
    'div',
    'view-header',
    h('div', 'view-header-left'),
    h('div', 'view-header-title-container mod-at-start mod-at-end', titleEl),
    h('div', 'view-actions', color.el, look.el, mode.el, outline.el, more.el),
  );

  const render = () => {
    titleEl.textContent = state.title;
    titleEl.title = state.title;
    // The icon shows what a click switches to, like the reading / edit button.
    color.set({ icon: state.dark ? 'sun' : 'moon', label: t(state.dark ? 'header.toLight' : 'header.toDark') });
    const reading = state.mode === 'reading';
    mode.set({ icon: reading ? 'edit' : 'book-open', label: `${t(reading ? 'header.edit' : 'header.read')} (${shortcutLabel('Mod-e')})` });
    outline.set({ label: `${t(state.outline ? 'header.hideOutline' : 'header.showOutline')} (${shortcutLabel('Mod-Shift-o')})`, pressed: state.outline });
  };
  render();

  return {
    el,
    update(next) {
      Object.assign(state, next);
      render();
    },
    showsLookButtons: () => getComputedStyle(look.el).display !== 'none',
    lookAnchor: () => (getComputedStyle(look.el).display !== 'none' ? look.el : more.el),
  };
}
