// Outline (table of contents) in the right sidebar. The DOM reproduces Obsidian's
// outline pane, so community themes style it like their own sidebars.
import { LIMITS } from '../../shared/settings';
import { t } from '../i18n';
import type { Heading } from '../markdown/headings';
import { svgIconElement } from '../render/icons';
import { h, iconButton } from './dom';

export interface OutlineOptions {
  width: number;
  onSelect(index: number): void;
  onClose(): void;
  /** The user has finished dragging the edge (or reset it with a double click). */
  onResize(width: number): void;
}

export interface OutlineHandle {
  /** `.workspace-split.mod-right-split`, to be placed next to the root split. */
  el: HTMLElement;
  setHeadings(headings: readonly Heading[]): void;
  /** Index of the heading whose section is being read, or -1. */
  setActive(index: number): void;
  setWidth(width: number): void;
  focusFilter(): void;
}

export const DEFAULT_WIDTH = 260;

interface Node {
  index: number;
  /** Identity that survives edits elsewhere: the texts of the ancestors and the heading. */
  key: string;
  parent: Node | null;
  children: Node[];
  item: HTMLElement;
  self: HTMLElement;
}

export function createOutline(opts: OutlineOptions): OutlineHandle {
  let headings: readonly Heading[] = [];
  let nodes: Node[] = [];
  let signature: string | null = null;
  let active = -1;
  let query = '';
  let width = opts.width;
  const collapsed = new Set<string>();

  const tree = h('div', 'imark-outline-tree');
  tree.setAttribute('role', 'tree');
  tree.setAttribute('aria-label', t('outline.title'));
  const empty = h('div', 'pane-empty');

  // ---- header and filter ---------------------------------------------------------

  const toggleAll = iconButton({
    icon: 'chevrons-down-up',
    label: t('outline.collapseAll'),
    cls: 'nav-action-button',
    onClick: () => {
      const parents = nodes.filter((n) => n.children.length);
      const collapse = !parents.some((n) => collapsed.has(n.key));
      for (const n of parents) setCollapsed(n, collapse);
      updateToggleAll();
      markActive();
    },
  });
  const close = iconButton({ icon: 'x', label: t('outline.close'), cls: 'nav-action-button', onClick: () => opts.onClose() });
  const input = h('input');
  input.type = 'search';
  input.placeholder = t('outline.filter');
  input.setAttribute('aria-label', t('outline.filter'));
  input.spellcheck = false;
  const clear = h('div', 'search-input-clear-button');
  clear.setAttribute('aria-label', t('outline.clear'));
  clear.addEventListener('mousedown', (e) => e.preventDefault());
  clear.addEventListener('click', () => setQuery(''));
  const search = h('div', 'search-input-container', input, clear);

  const header = h(
    'div',
    'nav-header',
    h('div', 'imark-outline-title', t('outline.title')),
    h('div', 'nav-buttons-container', toggleAll.el, close.el),
  );
  const content = h('div', 'view-content', tree, empty);
  const leafContent = h('div', 'workspace-leaf-content', header, search, content);
  leafContent.setAttribute('data-type', 'outline');
  const handle = h('hr', 'workspace-leaf-resize-handle');
  const el = h(
    'div',
    'workspace-split mod-horizontal mod-sidedock mod-right-split imark-outline',
    handle,
    h('div', 'workspace-tabs mod-top mod-top-right-space', h('div', 'workspace-tab-container', h('div', 'workspace-leaf', leafContent))),
  );
  el.setAttribute('role', 'complementary');
  el.setAttribute('aria-label', t('outline.title'));

  const setQuery = (value: string) => {
    if (input.value !== value) input.value = value;
    query = value.trim().toLowerCase();
    search.classList.toggle('has-value', !!value);
    render();
  };
  input.addEventListener('input', () => setQuery(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape' && input.value) {
      e.preventDefault();
      e.stopPropagation();
      setQuery('');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      visibleNodes()[0]?.self.focus();
    } else if (e.key === 'Enter') {
      const first = visibleNodes().find((n) => !query || matches(n));
      if (first) opts.onSelect(first.index);
    }
  });

  // ---- tree -------------------------------------------------------------------------

  const matches = (n: Node) => headings[n.index].text.toLowerCase().includes(query);

  function build() {
    nodes = [];
    const seen = new Map<string, number>();
    const stack: Node[] = [];
    headings.forEach((heading, index) => {
      while (stack.length && headings[stack[stack.length - 1].index].level >= heading.level) stack.pop();
      const parent = stack[stack.length - 1] ?? null;
      const base = `${parent?.key ?? ''}\u0001${heading.text}`;
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      const node: Node = { index, key: `${base}\u0002${n}`, parent, children: [], item: h('div', 'tree-item'), self: h('div', 'tree-item-self is-clickable') };
      parent?.children.push(node);
      nodes.push(node);
      stack.push(node);
    });
  }

  function render() {
    const shown = new Set<Node>();
    if (query) {
      for (const n of nodes) if (matches(n)) for (let p: Node | null = n; p && !shown.has(p); p = p.parent) shown.add(p);
    } else nodes.forEach((n) => shown.add(n));

    const roots: HTMLElement[] = [];
    const childBoxes = new Map<Node, HTMLElement>();
    for (const n of nodes) {
      n.item.replaceChildren();
      if (!shown.has(n)) continue;
      const hasChildren = n.children.some((c) => shown.has(c));
      const { self } = n;
      const heading = headings[n.index];
      self.replaceChildren();
      self.className = 'tree-item-self is-clickable';
      self.dataset.index = String(n.index);
      self.setAttribute('role', 'treeitem');
      self.setAttribute('aria-level', String(depth(n)));
      self.tabIndex = -1;
      self.title = heading.text;
      if (hasChildren) {
        self.classList.add('mod-collapsible');
        const icon = h('div', 'tree-item-icon collapse-icon', svgIconElement('right-triangle'));
        icon.setAttribute('aria-hidden', 'true');
        self.appendChild(icon);
      }
      self.appendChild(label(heading.text));
      n.item.dataset.level = String(heading.level);
      n.item.appendChild(self);
      if (hasChildren) {
        const box = h('div', 'tree-item-children');
        box.setAttribute('role', 'group');
        childBoxes.set(n, box);
        n.item.appendChild(box);
      }
      const host = n.parent && childBoxes.get(n.parent);
      if (host) host.appendChild(n.item);
      else roots.push(n.item);
      showCollapsed(n, hasChildren);
    }
    tree.replaceChildren(...roots);
    empty.style.display = shown.size ? 'none' : '';
    empty.textContent = headings.length ? t('outline.noMatch') : t('outline.empty');
    search.style.display = headings.length ? '' : 'none';
    updateToggleAll();
    markActive();
  }

  const depth = (n: Node) => {
    let d = 1;
    for (let p = n.parent; p; p = p.parent) d++;
    return d;
  };

  function label(text: string): HTMLElement {
    const inner = h('div', 'tree-item-inner');
    const at = query ? text.toLowerCase().indexOf(query) : -1;
    if (at < 0) inner.textContent = text || '\u00a0';
    else inner.append(text.slice(0, at), h('span', 'search-result-file-matched-text', text.slice(at, at + query.length)), text.slice(at + query.length));
    return inner;
  }

  const isCollapsed = (n: Node) => !query && collapsed.has(n.key);

  function showCollapsed(n: Node, hasChildren = n.children.length > 0) {
    const c = hasChildren && isCollapsed(n);
    n.item.classList.toggle('is-collapsed', c);
    n.self.querySelector('.collapse-icon')?.classList.toggle('is-collapsed', c);
    if (hasChildren) n.self.setAttribute('aria-expanded', String(!c));
    else n.self.removeAttribute('aria-expanded');
  }

  function setCollapsed(n: Node, value: boolean) {
    if (value) collapsed.add(n.key);
    else collapsed.delete(n.key);
    showCollapsed(n);
  }

  function updateToggleAll() {
    const parents = nodes.filter((n) => n.children.length);
    const expand = parents.some((n) => collapsed.has(n.key));
    toggleAll.set({ icon: expand ? 'chevrons-up-down' : 'chevrons-down-up', label: t(expand ? 'outline.expandAll' : 'outline.collapseAll'), hidden: !parents.length });
  }

  /** Nodes that are on screen or reachable by scrolling, in order. */
  function visibleNodes(): Node[] {
    return nodes.filter((n) => {
      if (!n.item.isConnected) return false;
      for (let p = n.parent; p; p = p.parent) if (isCollapsed(p)) return false;
      return true;
    });
  }

  let activeNode: Node | null = null;
  function markActive() {
    let n: Node | null = active >= 0 ? (nodes[active] ?? null) : null;
    // A heading inside a collapsed (or filtered) branch is represented by its nearest visible ancestor.
    for (let p = n?.parent ?? null; p; p = p.parent) if (isCollapsed(p)) n = p;
    while (n && !n.item.isConnected) n = n.parent;
    if (activeNode !== n) {
      activeNode?.self.classList.remove('is-active');
      activeNode?.self.removeAttribute('aria-current');
    }
    activeNode = n;
    const tabStop = n ?? visibleNodes()[0];
    for (const x of nodes) if (x.self.tabIndex === 0) x.self.tabIndex = -1;
    if (tabStop) tabStop.self.tabIndex = 0;
    if (!n) return;
    n.self.classList.add('is-active');
    n.self.setAttribute('aria-current', 'location');
    // Keep it in view, unless the user is working in the outline.
    if (content.matches(':hover') || content.contains(document.activeElement)) return;
    const box = content.getBoundingClientRect();
    const r = n.self.getBoundingClientRect();
    if (box.height && (r.top < box.top + 24 || r.bottom > box.bottom - 24)) content.scrollTop += r.top - box.top - box.height / 2;
  }

  const nodeOf = (target: EventTarget | null) => {
    const self = (target as HTMLElement | null)?.closest<HTMLElement>('.tree-item-self');
    return self ? nodes[Number(self.dataset.index)] : undefined;
  };

  tree.addEventListener('mousedown', (e) => e.preventDefault());
  tree.addEventListener('click', (e) => {
    const n = nodeOf(e.target);
    if (!n) return;
    if ((e.target as HTMLElement).closest('.collapse-icon')) {
      if (query) return;
      setCollapsed(n, !collapsed.has(n.key));
      updateToggleAll();
      markActive();
    } else opts.onSelect(n.index);
  });
  tree.addEventListener('keydown', (e) => {
    const n = nodeOf(e.target);
    if (!n || e.ctrlKey || e.metaKey || e.altKey) return;
    const list = visibleNodes();
    const at = list.indexOf(n);
    const focus = (x: Node | undefined | null) => x?.self.focus();
    switch (e.key) {
      case 'ArrowDown':
        focus(list[at + 1]);
        break;
      case 'ArrowUp':
        if (at > 0) focus(list[at - 1]);
        else input.focus();
        break;
      case 'Home':
        focus(list[0]);
        break;
      case 'End':
        focus(list[list.length - 1]);
        break;
      case 'ArrowRight':
        if (isCollapsed(n)) setCollapsed(n, false);
        else if (n.children.length) focus(list[at + 1]);
        break;
      case 'ArrowLeft':
        if (n.children.length && !isCollapsed(n) && !query) setCollapsed(n, true);
        else focus(n.parent);
        break;
      case 'Enter':
      case ' ':
        opts.onSelect(n.index);
        break;
      default:
        return;
    }
    updateToggleAll();
    e.preventDefault();
    e.stopPropagation();
  });

  // ---- resizing ----------------------------------------------------------------------

  const { min, max } = LIMITS.outlineWidth;
  const clamp = (w: number) => Math.round(Math.max(min, Math.min(w, max, Math.max(min, window.innerWidth * 0.6))));
  const setWidth = (w: number) => {
    width = clamp(w);
    el.style.setProperty('--imark-outline-width', `${width}px`);
    handle.setAttribute('aria-valuenow', String(width));
  };
  handle.setAttribute('role', 'separator');
  handle.setAttribute('aria-orientation', 'vertical');
  handle.setAttribute('aria-label', t('outline.resize'));
  handle.setAttribute('aria-valuemin', String(min));
  handle.setAttribute('aria-valuemax', String(max));
  handle.title = t('outline.resize');
  handle.tabIndex = 0;
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const start = el.getBoundingClientRect().width;
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add('imark-resizing');
    const move = (ev: PointerEvent) => setWidth(start + startX - ev.clientX);
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      document.body.classList.remove('imark-resizing');
      if (Math.abs(width - start) >= 1) opts.onResize(width);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });
  handle.addEventListener('dblclick', () => {
    setWidth(DEFAULT_WIDTH);
    opts.onResize(width);
  });
  handle.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowLeft' ? 16 : e.key === 'ArrowRight' ? -16 : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    setWidth(width + step);
    opts.onResize(width);
  });

  setWidth(width);
  render();

  return {
    el,
    setHeadings(next) {
      headings = next;
      const sig = next.map((x) => `${x.level} ${x.text}`).join('\n');
      if (sig === signature) return; // only positions changed
      signature = sig;
      const before = nodes;
      build();
      // Editing the text of a heading must not unfold it (or what is below it).
      if (before.length === nodes.length) before.forEach((n, i) => collapsed.has(n.key) && collapsed.add(nodes[i].key));
      const keys = new Set(nodes.map((n) => n.key));
      for (const k of collapsed) if (!keys.has(k)) collapsed.delete(k);
      if (active >= nodes.length) active = -1;
      activeNode = null;
      render();
    },
    setActive(index) {
      if (index === active) return;
      active = index;
      markActive();
    },
    setWidth,
    focusFilter() {
      input.focus();
      input.select();
    },
  };
}
