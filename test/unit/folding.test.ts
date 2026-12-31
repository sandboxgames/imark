// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { markdown } from '@codemirror/lang-markdown';
import { foldedRanges } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { foldAllHeadings, folding, foldRangeAround, foldRangeAt, hasFolds, toggleFoldAtCursor, unfoldAround, unfoldEverything } from '../../src/webview/editor/folding';

const NOTE = ['# One', '', 'text', '', '## Two', '', '- a', '  - b', '    more', '- c', '', '## Three', '', 'end', ''].join('\n');

const state = (doc: string) => EditorState.create({ doc, extensions: [markdown(), folding()] });
const lineText = (s: EditorState, line: number) => {
  const r = foldRangeAt(s, s.doc.line(line));
  return r && s.sliceDoc(r.from, r.to);
};

let view: EditorView | undefined;
const open = (doc: string, anchor = 0) => (view = new EditorView({ state: EditorState.create({ doc, selection: { anchor }, extensions: [markdown(), folding()] }), parent: document.body }));
const folds = (v: EditorView) => {
  const out: string[] = [];
  foldedRanges(v.state).between(0, v.state.doc.length, (from, to) => void out.push(v.state.sliceDoc(from, to)));
  return out;
};
afterEach(() => view?.destroy());

describe('folding', () => {
  it('folds a heading up to the next one of the same or a higher level', () => {
    const s = state(NOTE);
    expect(lineText(s, 1)).toBe(NOTE.slice('# One'.length, -1));
    expect(lineText(s, 5)).toBe('\n\n- a\n  - b\n    more\n- c');
    expect(lineText(s, 12)).toBe('\n\nend');
  });

  it('folds what is nested in a list item', () => {
    const s = state(NOTE);
    expect(lineText(s, 7)).toBe('\n  - b\n    more');
    expect(lineText(s, 8)).toBeNull();
    expect(lineText(s, 10)).toBeNull();
  });

  it('has nothing to fold in an empty section or in a code block', () => {
    const s = state('# A\n\n# B\ntext\n```\n# not a heading\nx\n```\n');
    expect(lineText(s, 1)).toBeNull();
    expect(lineText(s, 6)).toBeNull();
  });

  it('finds the closest range around the cursor', () => {
    const s = state(NOTE);
    const from = (text: string) => foldRangeAround(s, NOTE.indexOf(text))?.from;
    expect(from('more')).toBe(NOTE.indexOf('- a') + 3);
    expect(from('text')).toBe('# One'.length);
    expect(from('end')).toBe(NOTE.indexOf('## Three') + 8);
    expect(foldRangeAround(state('no heading here'), 3)).toBeNull();
  });

  it('keeps the cursor out of the fold and unfolds again', () => {
    const v = open(NOTE, NOTE.indexOf('end'));
    expect(toggleFoldAtCursor(v)).toBe(true);
    expect(folds(v)).toEqual(['\n\nend']);
    expect(v.state.selection.main.head).toBe(NOTE.indexOf('## Three') + 8);
    expect(toggleFoldAtCursor(v)).toBe(true);
    expect(hasFolds(v.state)).toBe(false);
  });

  it('folds and unfolds all headings', () => {
    const v = open(NOTE, NOTE.indexOf('end'));
    foldAllHeadings(v);
    expect(folds(v)).toHaveLength(3);
    expect(v.state.selection.main.head).toBe('# One'.length);
    const at = NOTE.indexOf('end');
    v.dispatch({ effects: unfoldAround(v.state, at) });
    expect(folds(v)).toEqual(['\n\n- a\n  - b\n    more\n- c']);
    unfoldEverything(v);
    expect(folds(v)).toEqual([]);
  });
});
