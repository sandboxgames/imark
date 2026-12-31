// Find in the reading view. The text of the rendered note is searched with the same
// engine as the source, and matches are marked with CSS highlights, which leave the
// rendered note itself unchanged.
import { SearchQuery } from '@codemirror/search';
import { EditorState } from '@codemirror/state';
import { MATCH_MARGIN } from '../editor/followMatch';
import { h } from '../ui/dom';
import { FindBar, MAX_MATCHES } from '../ui/findBar';

/** The text as it is read: blocks are separated by line breaks, controls are left out. */
export interface PlainText {
  text: string;
  /** Text nodes with the offset at which they start, in order. */
  pieces: { node: Text; from: number }[];
}

const SKIP = 'script, style, template, button, .katex-mathml, .code-block-flair, .imark-own-title .mod-header';
const BLOCK = 'p, li, h1, h2, h3, h4, h5, h6, td, th, dt, dd, pre, blockquote, div, section, summary, figcaption, text, foreignObject';

export function plainTextOf(root: Element): PlainText {
  const pieces: PlainText['pieces'] = [];
  const parts: string[] = [];
  let length = 0;
  let block: Element | null = null;
  const add = (s: string) => {
    parts.push(s);
    length += s.length;
  };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) =>
    node instanceof Element && node.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  );
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!(node instanceof Text)) {
      if ((node as Element).localName === 'br') add('\n');
      continue;
    }
    if (!node.data) continue;
    const own = node.parentElement!.closest(BLOCK);
    if (block && own !== block) add('\n');
    block = own;
    pieces.push({ node, from: length });
    // Outside of code a line break in the source is just a space.
    add(node.parentElement!.closest('pre') ? node.data : node.data.replace(/\s/g, ' '));
  }
  return { text: parts.join(''), pieces };
}

/** The place in the page of an offset; `end` prefers the end of a text node to the start of the next one. */
function placeOf({ pieces }: PlainText, offset: number, end: boolean): { node: Text; offset: number } {
  let lo = 0;
  let hi = pieces.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (end ? pieces[mid].from < offset : pieces[mid].from <= offset) lo = mid;
    else hi = mid - 1;
  }
  const { node, from } = pieces[lo];
  return { node, offset: Math.min(node.length, Math.max(0, offset - from)) };
}

export interface Match {
  from: number;
  to: number;
}

export function findMatches({ text }: PlainText, query: SearchQuery): Match[] {
  const out: Match[] = [];
  if (!query.valid) return out;
  const cursor = query.getCursor(EditorState.create({ doc: text }));
  for (let m = cursor.next(); !m.done && out.length < MAX_MATCHES; m = cursor.next()) {
    if (m.value.from < m.value.to) out.push({ from: m.value.from, to: m.value.to });
  }
  return out;
}

export interface ReadingSearchOptions {
  /** `.markdown-reading-view`; the bar is put at its top. */
  view: HTMLElement;
  /** Scroll container of the note. */
  scroller: HTMLElement;
  sizer: HTMLElement;
  /** The query is shared with the editor. */
  getQuery(): SearchQuery;
  setQuery(query: SearchQuery): void;
  /** Unfold what hides an element. */
  reveal(el: Element): void;
}

const ALL = 'imark-match';
const CURRENT = 'imark-match-current';

export class ReadingSearch {
  private bar: FindBar | null = null;
  private panel: HTMLElement | null = null;
  private query = new SearchQuery({ search: '' });
  private text: PlainText = { text: '', pieces: [] };
  private matches: Match[] = [];
  private current = -1;
  /** Offset from which text that is being typed is searched for; -1: from what is on screen. */
  private start = -1;
  private timer: number | undefined;
  /** The note is rendered again, code gets its colours, embedded notes arrive ... */
  private readonly observer = new MutationObserver(() => {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.refresh(), 60);
  });

  constructor(private readonly opts: ReadingSearchOptions) {
    for (const type of ['wheel', 'pointerdown'] as const) opts.scroller.addEventListener(type, () => (this.start = -1), { passive: true });
  }

  get isOpen(): boolean {
    return this.bar !== null;
  }

  /** Show the bar (or go back to it), with the selected text as the query. */
  open(focus = true): void {
    if (!this.bar) {
      this.query = this.opts.getQuery();
      this.bar = new FindBar({
        query: this.query,
        onChange: (query) => this.search(query),
        onNext: () => this.step(1),
        onPrevious: () => this.step(-1),
        onClose: () => this.close(),
      });
      this.panel = h('div', 'imark-find-panel', this.bar.el);
      this.opts.view.prepend(this.panel);
      this.observer.observe(this.opts.sizer, { childList: true, characterData: true, subtree: true });
      this.refresh();
    }
    if (!focus) return;
    const selection = document.getSelection();
    const selected = selection && !selection.isCollapsed && this.opts.sizer.contains(selection.anchorNode) ? selection.toString().trim() : '';
    if (selected && selected.length <= 100 && !selected.includes('\n')) {
      const { caseSensitive, wholeWord, replace } = this.query;
      this.start = this.offsetOf(selection!.getRangeAt(0));
      this.bar.setQuery(new SearchQuery({ search: selected, caseSensitive, wholeWord, replace, literal: true }));
      this.search(new SearchQuery({ search: selected, caseSensitive, wholeWord, replace, literal: true }));
    }
    this.bar.find.focus();
    this.bar.find.select();
  }

  /** Close the bar; the current match stays selected. */
  close(): void {
    if (!this.bar) return;
    const match = this.matches[this.current];
    this.observer.disconnect();
    window.clearTimeout(this.timer);
    this.panel?.remove();
    this.bar = this.panel = null;
    this.opts.scroller.focus({ preventScroll: true });
    if (match) {
      const { startContainer, startOffset, endContainer, endOffset } = this.rangeOf(match);
      document.getSelection()?.setBaseAndExtent(startContainer, startOffset, endContainer, endOffset);
    }
    this.matches = [];
    this.current = -1;
    this.start = -1;
    this.markAll();
  }

  /** Keys while the bar is open, wherever the focus is. */
  onKeyDown(e: KeyboardEvent): boolean {
    if (!this.bar) return false;
    const mod = (e.metaKey || e.ctrlKey) && !e.altKey;
    if (e.key === 'Escape') this.close();
    else if (e.key === 'F3' || (mod && e.key.toLowerCase() === 'g')) this.step(e.shiftKey ? -1 : 1);
    else return false;
    return true;
  }

  private search(query: SearchQuery) {
    if (this.start < 0) this.start = this.current >= 0 ? this.matches[this.current].from : this.firstOnScreen();
    this.query = query;
    this.opts.setQuery(query);
    this.matches = findMatches(this.text, query);
    const next = this.matches.findIndex((m) => m.from >= this.start);
    this.current = this.matches.length ? Math.max(0, next) : -1;
    this.markAll();
    this.scroll();
  }

  private step(dir: 1 | -1) {
    const n = this.matches.length;
    if (!n) return;
    if (this.current < 0) {
      const from = this.firstOnScreen();
      const next = this.matches.findIndex((m) => m.from >= from);
      this.current = dir > 0 ? Math.max(0, next) : ((next < 0 ? n : next) - 1 + n) % n;
    } else this.current = (this.current + dir + n) % n;
    this.start = this.matches[this.current].from;
    this.markCurrent();
    this.scroll();
  }

  /** Search again after the page has changed; the current match stays the current one. */
  private refresh() {
    if (!this.bar) return;
    this.text = plainTextOf(this.opts.sizer);
    const from = this.matches[this.current]?.from ?? -1;
    this.matches = findMatches(this.text, this.query);
    this.current = from < 0 ? -1 : this.matches.findIndex((m) => m.from >= from);
    this.markAll();
  }

  // ---- places ----------------------------------------------------------------------

  private rangeOf({ from, to }: Match): Range {
    const start = placeOf(this.text, from, false);
    const end = placeOf(this.text, to, true);
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    return range;
  }

  private offsetOf(range: Range): number {
    const piece = this.text.pieces.find(({ node }) => range.intersectsNode(node));
    if (!piece) return 0;
    return piece.from + (piece.node === range.startContainer ? range.startOffset : 0);
  }

  /** Offset of the first text that is not above the visible part of the note. */
  private firstOnScreen(): number {
    const { pieces } = this.text;
    const top = this.opts.scroller.getBoundingClientRect().top;
    const range = document.createRange();
    let lo = 0;
    let hi = pieces.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      let i = mid;
      let r: DOMRect;
      // Folded text has no place on the screen.
      do {
        range.selectNodeContents(pieces[i].node);
        r = range.getBoundingClientRect();
      } while (!r.height && ++i <= hi);
      if (r.height && r.bottom <= top + 1) lo = i + 1;
      else hi = mid;
    }
    return pieces[Math.min(lo, pieces.length - 1)]?.from ?? 0;
  }

  /** Scroll so that the current match can be seen. */
  private scroll() {
    const match = this.matches[this.current];
    if (!match) return;
    const range = this.rangeOf(match);
    const { scroller } = this.opts;
    this.opts.reveal(range.startContainer.parentElement!);
    // Wide tables, code and formulas scroll sideways on their own.
    for (let el = range.startContainer.parentElement; el && el !== scroller; el = el.parentElement) {
      if (el.scrollWidth <= el.clientWidth + 1 || !/auto|scroll/.test(getComputedStyle(el).overflowX)) continue;
      const r = range.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      if (r.left < box.left || r.right > box.right) el.scrollLeft += r.left - box.left - box.width / 3;
    }
    const r = range.getBoundingClientRect();
    const box = scroller.getBoundingClientRect();
    const margin = Math.min(MATCH_MARGIN, box.height / 3);
    if (r.top < box.top + margin) scroller.scrollTop += r.top - box.top - margin;
    else if (r.bottom > box.bottom - margin) scroller.scrollTop += r.bottom - box.bottom + margin;
  }

  // ---- highlights ------------------------------------------------------------------

  private markAll() {
    highlight(ALL, this.matches.map((match) => this.areaOf(match)));
    this.markCurrent();
  }

  private markCurrent() {
    const match = this.matches[this.current];
    this.bar?.showCount(this.matches.length, this.current + 1);
    highlight(CURRENT, match ? [this.areaOf(match)] : [], 1);
  }

  /** Like `rangeOf`, but static: thousands of live ranges would slow down every change of the page. */
  private areaOf({ from, to }: Match): StaticRange {
    const start = placeOf(this.text, from, false);
    const end = placeOf(this.text, to, true);
    return new StaticRange({ startContainer: start.node, startOffset: start.offset, endContainer: end.node, endOffset: end.offset });
  }
}

function highlight(name: string, areas: StaticRange[], priority = 0) {
  if (typeof Highlight === 'undefined' || !CSS.highlights) return;
  if (!areas.length) {
    CSS.highlights.delete(name);
    return;
  }
  const value = new Highlight();
  for (const area of areas) value.add(area);
  value.priority = priority;
  CSS.highlights.set(name, value);
}
