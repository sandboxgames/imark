// The one menu implementation of the editor UI (header menu, context menus, table
// menus). The DOM uses Obsidian's menu classes so themes style it. The menu never
// takes the focus: the editor or table cell it belongs to keeps its selection, and
// the arrow keys are handled by a capturing listener while the menu is open.
import { svgIconElement } from '../render/icons';

export interface MenuItem {
  icon?: string;
  label: string;
  /** Shortcut text shown on the right (see `shortcutLabel`). */
  shortcut?: string;
  disabled?: boolean;
  /** Shows a check mark (`true`) or reserves its place (`false`). */
  checked?: boolean;
  /** Destructive action. */
  warning?: boolean;
  action?(): void;
  submenu?: MenuEntry[];
}

export type MenuEntry = MenuItem | 'sep';

export type MenuPlace =
  /** Pointer position (context menu). */
  | { x: number; y: number }
  /** Below an element, aligned to its start or end edge. */
  | { anchor: HTMLElement; align?: 'start' | 'end' };

export interface MenuOptions {
  className?: string;
  onClose?(): void;
}

export interface MenuHandle {
  close(): void;
}

const MARGIN = 8;
let current: OpenMenu | null = null;

/** Open a menu; an already open one is closed first. */
export function openMenu(entries: MenuEntry[], place: MenuPlace, opts: MenuOptions = {}): MenuHandle {
  closeMenu();
  const menu = new OpenMenu(entries, place, opts);
  current = menu;
  return { close: () => current === menu && closeMenu() };
}

export function closeMenu(): void {
  const menu = current;
  current = null;
  menu?.dispose();
}

/** The element an open menu is anchored to, so that its button can act as a toggle. */
export function menuAnchor(): HTMLElement | null {
  return current?.anchor ?? null;
}

interface Level {
  el: HTMLElement;
  items: { el: HTMLElement; item: MenuItem }[];
  selected: number;
  /** Row of the parent level this submenu belongs to. */
  owner: HTMLElement | null;
}

class OpenMenu {
  readonly anchor: HTMLElement | null;
  private readonly levels: Level[] = [];
  private hoverTimer: number | undefined;

  constructor(
    entries: MenuEntry[],
    place: MenuPlace,
    private readonly opts: MenuOptions,
  ) {
    this.anchor = 'anchor' in place ? place.anchor : null;
    const el = this.addLevel(entries, null);
    if ('anchor' in place) {
      const r = place.anchor.getBoundingClientRect();
      const w = el.getBoundingClientRect().width;
      this.position(el, place.align === 'start' ? r.left : r.right - w, r.bottom + 4);
    } else {
      this.position(el, place.x, place.y);
    }
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('mousedown', this.onPointer, true);
    window.addEventListener('wheel', this.onWheel, { capture: true, passive: true });
    window.addEventListener('blur', closeMenu);
    window.addEventListener('resize', closeMenu);
  }

  dispose() {
    window.clearTimeout(this.hoverTimer);
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('mousedown', this.onPointer, true);
    window.removeEventListener('wheel', this.onWheel, true);
    window.removeEventListener('blur', closeMenu);
    window.removeEventListener('resize', closeMenu);
    for (const l of this.levels) l.el.remove();
    this.levels.length = 0;
    this.opts.onClose?.();
  }

  // ---- building ----------------------------------------------------------------

  private addLevel(entries: MenuEntry[], owner: HTMLElement | null): HTMLElement {
    const el = document.createElement('div');
    el.className = `menu imark-menu${this.opts.className ? ` ${this.opts.className}` : ''}`;
    el.setAttribute('role', 'menu');
    const level: Level = { el, items: [], selected: -1, owner };
    const hasIcons = entries.some((e) => e !== 'sep' && (e.icon || e.checked !== undefined));
    for (const entry of trimSeparators(entries)) {
      if (entry === 'sep') {
        const s = document.createElement('div');
        s.className = 'menu-separator';
        s.setAttribute('role', 'separator');
        el.appendChild(s);
        continue;
      }
      el.appendChild(this.buildItem(level, entry, hasIcons));
    }
    // Keep the focus (and the selection) where it is.
    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    document.body.appendChild(el);
    this.levels.push(level);
    return el;
  }

  private buildItem(level: Level, item: MenuItem, hasIcons: boolean): HTMLElement {
    const row = document.createElement('div');
    row.className = 'menu-item tappable';
    row.setAttribute('role', item.checked === undefined ? 'menuitem' : 'menuitemcheckbox');
    if (item.checked !== undefined) row.setAttribute('aria-checked', String(item.checked));
    if (item.disabled) {
      row.classList.add('is-disabled');
      row.setAttribute('aria-disabled', 'true');
    }
    if (item.warning) row.classList.add('is-warning');
    if (hasIcons) {
      const icon = document.createElement('div');
      icon.className = 'menu-item-icon';
      const name = item.icon ?? (item.checked ? 'check' : '');
      if (name) icon.appendChild(svgIconElement(name));
      row.appendChild(icon);
    }
    const title = document.createElement('div');
    title.className = 'menu-item-title';
    title.textContent = item.label;
    row.appendChild(title);
    if (item.icon && item.checked) {
      const check = document.createElement('div');
      check.className = 'menu-item-icon mod-checked';
      check.appendChild(svgIconElement('check'));
      row.appendChild(check);
    }
    if (item.shortcut) {
      const sc = document.createElement('div');
      sc.className = 'menu-item-shortcut';
      sc.textContent = item.shortcut;
      row.appendChild(sc);
    }
    if (item.submenu) {
      row.classList.add('has-submenu');
      row.setAttribute('aria-haspopup', 'menu');
      const more = document.createElement('div');
      more.className = 'menu-item-icon mod-submenu';
      more.appendChild(svgIconElement('chevron-right'));
      row.appendChild(more);
    }
    const index = level.items.push({ el: row, item }) - 1;
    row.addEventListener('mousemove', () => {
      if (level.selected === index) return;
      this.select(level, index);
      window.clearTimeout(this.hoverTimer);
      this.hoverTimer = window.setTimeout(() => {
        if (item.submenu && !item.disabled) this.openSubmenu(level, index, false);
        else this.closeBelow(level);
      }, 120);
    });
    row.addEventListener('click', (e) => {
      e.stopPropagation();
      this.activate(level, index);
    });
    return row;
  }

  private position(el: HTMLElement, x: number, y: number) {
    const r = el.getBoundingClientRect();
    el.style.left = `${Math.max(MARGIN, Math.min(x, window.innerWidth - r.width - MARGIN))}px`;
    el.style.top = `${Math.max(MARGIN, Math.min(y, window.innerHeight - r.height - MARGIN))}px`;
  }

  // ---- behaviour ----------------------------------------------------------------

  private select(level: Level, index: number) {
    level.items[level.selected]?.el.classList.remove('selected');
    level.selected = index;
    const row = level.items[index]?.el;
    row?.classList.add('selected');
    row?.scrollIntoView({ block: 'nearest' });
  }

  private activate(level: Level, index: number) {
    const entry = level.items[index];
    if (!entry || entry.item.disabled) return;
    if (entry.item.submenu) {
      this.openSubmenu(level, index, true);
      return;
    }
    closeMenu();
    entry.item.action?.();
  }

  private openSubmenu(level: Level, index: number, selectFirst: boolean) {
    const { el: row, item } = level.items[index];
    if (!item.submenu) return;
    const next = this.levels[this.levels.indexOf(level) + 1];
    if (next?.owner !== row) {
      this.closeBelow(level);
      const el = this.addLevel(item.submenu, row);
      const r = row.getBoundingClientRect();
      const w = el.getBoundingClientRect().width;
      const fits = r.right + w + MARGIN <= window.innerWidth;
      this.position(el, fits ? r.right - 2 : r.left - w + 2, r.top - 6);
      row.setAttribute('aria-expanded', 'true');
    }
    if (selectFirst) this.move(this.levels[this.levels.indexOf(level) + 1], 1);
  }

  private closeBelow(level: Level) {
    while (this.levels.length > 1 && this.levels[this.levels.length - 1] !== level) {
      const l = this.levels.pop()!;
      l.owner?.setAttribute('aria-expanded', 'false');
      l.el.remove();
    }
  }

  private move(level: Level, step: 1 | -1, from = level.selected) {
    const n = level.items.length;
    for (let i = 1; i <= n; i++) {
      const index = (((from < 0 && step < 0 ? 0 : from) + step * i) % n + n) % n;
      if (!level.items[index].item.disabled) return this.select(level, index);
    }
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.isComposing) return;
    // The deepest level that has a selection receives the keys.
    let level = this.levels[this.levels.length - 1];
    if (level.selected < 0 && this.levels.length > 1) level = this.levels[this.levels.length - 2];
    switch (e.key) {
      case 'ArrowDown':
        this.move(level, 1);
        break;
      case 'ArrowUp':
        this.move(level, -1);
        break;
      case 'Home':
        this.move(level, 1, -1);
        break;
      case 'End':
        this.move(level, -1, level.items.length);
        break;
      case 'ArrowRight':
        if (level.items[level.selected]?.item.submenu) this.activate(level, level.selected);
        break;
      case 'ArrowLeft':
        if (this.levels.length > 1) this.closeBelow(this.levels[this.levels.length - 2]);
        break;
      case 'Enter':
      case ' ':
        if (level.selected >= 0) this.activate(level, level.selected);
        break;
      case 'Escape':
      case 'Tab':
        closeMenu();
        break;
      default:
        // Modifier keys alone do nothing; any other key dismisses the menu and goes on to the editor.
        if (!/^(Shift|Control|Alt|Meta)$/.test(e.key)) closeMenu();
        return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  private readonly onPointer = (e: MouseEvent) => {
    const target = e.target as Node;
    if (this.levels.some((l) => l.el.contains(target))) return;
    // The click on the menu's own button is left to that button, which closes the menu.
    if (this.anchor?.contains(target)) return;
    closeMenu();
  };

  private readonly onWheel = (e: WheelEvent) => {
    if (!this.levels.some((l) => l.el.contains(e.target as Node))) closeMenu();
  };
}

function trimSeparators(entries: MenuEntry[]): MenuEntry[] {
  const out = entries.filter((e, i) => !(e === 'sep' && (i === 0 || entries[i - 1] === 'sep')));
  while (out[out.length - 1] === 'sep') out.pop();
  return out;
}

// ---- shortcut labels ------------------------------------------------------------------------

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const KEY_NAMES: Record<string, [mac: string, other: string]> = {
  Mod: ['⌘', 'Ctrl'],
  Alt: ['⌥', 'Alt'],
  Shift: ['⇧', 'Shift'],
  Backspace: ['⌫', 'Backspace'],
  Delete: ['⌦', 'Delete'],
  Enter: ['↩', 'Enter'],
  Escape: ['⎋', 'Esc'],
  ArrowUp: ['↑', 'Up'],
  ArrowDown: ['↓', 'Down'],
};

/** Readable shortcut for a CodeMirror key name (`Mod-Shift-Enter` -> `⌘⇧↩` / `Ctrl+Shift+Enter`). */
export function shortcutLabel(spec: string, mac = MAC): string {
  const parts = spec
    .split(/-(?!$)/)
    .map((p) => KEY_NAMES[p]?.[mac ? 0 : 1] ?? p.toUpperCase());
  return parts.join(mac ? '' : '+');
}
