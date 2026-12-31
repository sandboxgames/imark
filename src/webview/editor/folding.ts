// Folding of heading sections and nested lists, with Obsidian's fold indicators
// (`.cm-fold-indicator`) shown to the left of the line.
import { codeFolding, foldEffect, foldedRanges, syntaxTree, unfoldAll, unfoldEffect } from '@codemirror/language';
import type { EditorState, Extension, Line, Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type Command, type DecorationSet, type KeyBinding, type ViewUpdate } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { headingAtLine, headingsOf, sectionEndLine } from '../markdown/headings';
import { t } from '../i18n';
import { svgIconElement } from '../render/icons';

export interface FoldRange {
  from: number;
  to: number;
}

const LIST_LINE = /^(\s*(?:>\s?)*\s*)(?:[-*+]|\d+[.)])\s/;

/** End of the last non-blank line in `first..last` (one-based), or -1. */
function contentEnd(state: EditorState, first: number, last: number): number {
  for (let n = Math.min(last, state.doc.lines); n >= first; n--) {
    const line = state.doc.line(n);
    if (line.text.trim()) return line.to;
  }
  return -1;
}

/** What folds at this line: the section of a heading, or the nested content of a list item. */
export function foldRangeAt(state: EditorState, line: Line): FoldRange | null {
  const headings = headingsOf(state.doc);
  const index = headingAtLine(headings, line.number - 1);
  if (index >= 0 && headings[index].line === line.number - 1) {
    const to = contentEnd(state, headings[index].endLine + 2, sectionEndLine(headings, index, state.doc.lines) + 1);
    return to > headings[index].to ? { from: headings[index].to, to } : null;
  }
  const list = LIST_LINE.exec(line.text);
  if (!list) return null;
  let node = syntaxTree(state).resolveInner(line.from + list[1].length, 1);
  while (node.name !== 'ListItem' && node.parent) node = node.parent;
  if (node.name !== 'ListItem' || node.from < line.from || !(node.getChild('BulletList') || node.getChild('OrderedList'))) return null;
  const to = contentEnd(state, line.number + 1, state.doc.lineAt(node.to).number);
  return to > line.to ? { from: line.to, to } : null;
}

/** The fold that starts at `from`, if any. */
function foldAt(state: EditorState, from: number): FoldRange | null {
  let found: FoldRange | null = null;
  foldedRanges(state).between(from, from, (a, b) => {
    if (a === from) found = { from: a, to: b };
  });
  return found;
}

function toggleFold(view: EditorView, range: FoldRange): void {
  const folded = foldAt(view.state, range.from);
  if (folded) {
    view.dispatch({ effects: unfoldEffect.of(folded) });
    return;
  }
  // The cursor must not disappear inside the fold.
  const { head } = view.state.selection.main;
  view.dispatch({
    effects: foldEffect.of(range),
    selection: head > range.from && head <= range.to ? { anchor: range.from } : undefined,
  });
}

/** Innermost foldable range that starts at or contains the line of `pos`. */
export function foldRangeAround(state: EditorState, pos: number): FoldRange | null {
  const line = state.doc.lineAt(pos);
  const own = foldRangeAt(state, line);
  if (own) return own;
  // An enclosing list item, ...
  const indent = /^\s*/.exec(line.text)![0].length;
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(line.from + indent, 1); node; node = node.parent) {
    if (node.name !== 'ListItem') continue;
    const range = foldRangeAt(state, state.doc.lineAt(node.from));
    if (range && range.to >= line.from) return range;
  }
  // ... or the section the line is in.
  const headings = headingsOf(state.doc);
  const index = headingAtLine(headings, line.number - 1);
  return index < 0 ? null : foldRangeAt(state, state.doc.line(headings[index].line + 1));
}

export function isFolded(state: EditorState, range: FoldRange): boolean {
  return foldAt(state, range.from) !== null;
}

export const toggleFoldAtCursor: Command = (view) => {
  const range = foldRangeAround(view.state, view.state.selection.main.head);
  if (!range) return false;
  toggleFold(view, range);
  return true;
};

export function hasFolds(state: EditorState): boolean {
  return foldedRanges(state).size > 0;
}

export function foldAllHeadings(view: EditorView): void {
  const { state } = view;
  const headings = headingsOf(state.doc);
  const effects = [];
  let anchor = -1;
  const { head } = state.selection.main;
  for (const h of headings) {
    const range = foldRangeAt(state, state.doc.line(h.line + 1));
    if (!range || foldAt(state, range.from)) continue;
    effects.push(foldEffect.of(range));
    if (anchor < 0 && head > range.from && head <= range.to) anchor = range.from;
  }
  if (effects.length) view.dispatch({ effects, selection: anchor < 0 ? undefined : { anchor } });
}

export function unfoldEverything(view: EditorView): void {
  unfoldAll(view);
}

/** Effects that unfold everything hiding `pos`. */
export function unfoldAround(state: EditorState, pos: number) {
  const effects: ReturnType<typeof unfoldEffect.of>[] = [];
  foldedRanges(state).between(pos, pos, (from, to) => {
    if (from < pos && pos <= to) effects.push(unfoldEffect.of({ from, to }));
  });
  return effects;
}

// ---- indicators ---------------------------------------------------------------------------

class FoldIndicator extends WidgetType {
  constructor(
    readonly range: FoldRange,
    readonly folded: boolean,
    readonly heading: boolean,
  ) {
    super();
  }

  override eq(other: FoldIndicator) {
    return other.folded === this.folded && other.heading === this.heading;
  }

  toDOM(view: EditorView) {
    const el = document.createElement('span');
    el.className = `cm-fold-indicator${this.folded ? ' is-collapsed' : ''}${this.heading ? ' mod-heading' : ''}`;
    const icon = document.createElement('span');
    icon.className = `collapse-indicator collapse-icon${this.folded ? ' is-collapsed' : ''}`;
    icon.setAttribute('role', 'button');
    icon.setAttribute('aria-label', t(this.folded ? 'block.unfold' : 'block.fold'));
    icon.appendChild(svgIconElement('right-triangle'));
    el.appendChild(icon);
    icon.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      // The document may have changed since the widget was drawn: look the range up again.
      const range = foldRangeAt(view.state, view.state.doc.lineAt(view.posAtDOM(el)));
      if (range) toggleFold(view, range);
    });
    return el;
  }

  override ignoreEvent() {
    return true;
  }
}

function buildIndicators(view: EditorView): DecorationSet {
  const { state } = view;
  const out: Range<Decoration>[] = [];
  const headings = headingsOf(state.doc);
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = state.doc.lineAt(pos);
      pos = line.to + 1;
      const list = LIST_LINE.exec(line.text);
      const index = headingAtLine(headings, line.number - 1);
      const heading = index >= 0 && headings[index].line === line.number - 1;
      if (!list && !heading) continue;
      const range = foldRangeAt(state, line);
      if (!range) continue;
      const at = heading || !list ? line.from : line.from + list[1].length;
      out.push(Decoration.widget({ widget: new FoldIndicator(range, foldAt(state, range.from) !== null, heading), side: -1 }).range(at));
    }
  }
  return Decoration.set(out, true);
}

const indicatorPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildIndicators(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || foldedRanges(u.startState) !== foldedRanges(u.state) || syntaxTree(u.startState) !== syntaxTree(u.state)) {
        this.decorations = buildIndicators(u.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

export const foldKeys: KeyBinding[] = [
  { key: 'Ctrl-Shift-[', mac: 'Cmd-Alt-[', run: toggleFoldAtCursor },
  { key: 'Ctrl-Shift-]', mac: 'Cmd-Alt-]', run: toggleFoldAtCursor },
];

export function folding(): Extension {
  return [
    codeFolding({
      placeholderDOM(_view, onclick) {
        const el = document.createElement('span');
        el.className = 'cm-foldPlaceholder';
        el.textContent = '…';
        el.setAttribute('aria-label', t('block.folded'));
        el.title = t('block.folded');
        el.onclick = onclick;
        return el;
      },
    }),
    indicatorPlugin,
  ];
}
