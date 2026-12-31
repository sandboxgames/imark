import { describe, expect, it } from 'vitest';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState, EditorSelection } from '@codemirror/state';
import {
  clearFormatting,
  insertCallout,
  insertCodeBlock,
  insertDiagram,
  insertFootnote,
  insertHorizontalRule,
  insertMathBlock,
  insertTableSource,
  setHeading,
  toggleBold,
  toggleBulletList,
  toggleCheckbox,
  toggleTaskList,
} from '../../src/webview/editor/commands';
import { obsidianSyntax } from '../../src/webview/markdown/obsidianSyntax';

function run(cmd: (t: { state: EditorState; dispatch: (tr: import('@codemirror/state').Transaction) => void }) => boolean, doc: string, anchor: number, head = anchor) {
  let state = EditorState.create({ doc, selection: EditorSelection.single(anchor, head), extensions: markdown({ base: markdownLanguage, extensions: obsidianSyntax }) });
  const ok = cmd({ state, dispatch: (tr) => (state = tr.state) });
  return { ok, doc: state.doc.toString(), sel: state.selection.main };
}

describe('editing commands', () => {
  it('wraps a selection in bold and unwraps it again', () => {
    const r1 = run(toggleBold, 'hello world', 0, 5);
    expect(r1.doc).toBe('**hello** world');
    const r2 = run(toggleBold, r1.doc, r1.sel.from, r1.sel.to);
    expect(r2.doc).toBe('hello world');
  });
  it('bolds the word at the cursor', () => {
    expect(run(toggleBold, 'hello world', 2).doc).toBe('**hello** world');
  });
  it('inserts empty markers when not on a word', () => {
    const r = run(toggleBold, 'a  b', 2);
    expect(r.doc).toBe('a **** b');
    expect(r.sel.head).toBe(4);
  });
  it('sets and clears heading levels', () => {
    expect(run(setHeading(2), 'Title', 0).doc).toBe('## Title');
    expect(run(setHeading(3), '## Title', 0).doc).toBe('### Title');
    expect(run(setHeading(0), '## Title', 0).doc).toBe('Title');
  });
  it('toggles bullet lists over multiple lines', () => {
    const r = run(toggleBulletList, 'a\nb', 0, 3);
    expect(r.doc).toBe('- a\n- b');
    expect(run(toggleBulletList, r.doc, 0, r.doc.length).doc).toBe('a\nb');
  });
  it('toggles task lists and checkboxes', () => {
    expect(run(toggleTaskList, 'a', 0).doc).toBe('- [ ] a');
    expect(run(toggleCheckbox, '- [ ] a', 0).doc).toBe('- [x] a');
    expect(run(toggleCheckbox, '- [x] a', 0).doc).toBe('- [ ] a');
    expect(run(toggleCheckbox, '- a', 0).doc).toBe('- [ ] a');
    expect(run(toggleCheckbox, 'plain', 0).ok).toBe(false);
  });
});

/** Runs a command on a text with `|` as the cursor (or `‹` and `›` around the selection) and shows the cursor in the result. */
function edit(cmd: Parameters<typeof run>[0], text: string) {
  const doc = text.replace(/[|‹›]/g, '');
  const from = text.search(/[|‹]/);
  const to = text.includes('›') ? text.indexOf('›') - 1 : from;
  const r = run(cmd, doc, from, to);
  return `${r.doc.slice(0, r.sel.head)}|${r.doc.slice(r.sel.head)}`;
}

describe('inserting blocks', () => {
  it('puts a block on lines of its own', () => {
    expect(edit(insertCodeBlock, '|')).toBe('```|\n\n```');
    expect(edit(insertCodeBlock, 'one|two')).toBe('one\n\n```|\n\n```\n\ntwo');
    expect(edit(insertMathBlock, 'text\n|\nmore')).toBe('text\n\n$$\n|\n$$\n\nmore');
  });

  it('wraps the selected text', () => {
    expect(edit(insertCodeBlock, '‹let a = 1;›')).toBe('```|\nlet a = 1;\n```');
    expect(edit(insertMathBlock, '‹a^2›')).toBe('$$\na^2|\n$$');
    expect(edit(insertCallout, '‹one\ntwo›')).toBe('> [!note]\n> one\n> two|');
  });

  it('uses a longer fence around code that has fences', () => {
    expect(edit(insertCodeBlock, '‹```\nx\n```›')).toBe('````|\n```\nx\n```\n````');
  });

  it('stays inside a list item', () => {
    expect(edit(insertCodeBlock, '- item\n\n  |')).toBe('- item\n\n  ```|\n  \n  ```');
  });

  it('adds a callout at the end of a note', () => {
    expect(edit(insertCallout, 'text|')).toBe('text\n\n> [!note]\n> |');
    expect(edit(insertCallout, '|')).toBe('> [!note]\n> |');
  });

  it('never turns the line above a rule into a heading', () => {
    expect(edit(insertHorizontalRule, 'text\n|')).toBe('text\n\n---|');
    expect(edit(insertHorizontalRule, 'text|')).toBe('text\n\n---|');
  });

  it('keeps the selection when a table or diagram is added', () => {
    expect(edit(insertTableSource, '‹text›')).toMatch(/^text\n\n\| \| {4}\|/);
    const diagram = edit(insertDiagram, '‹text›');
    expect(diagram).toMatch(/^text\n\n```mermaid\nflowchart LR\n/);
    expect(diagram.endsWith(']|\n```')).toBe(true);
  });
});

describe('footnotes', () => {
  it('are numbered and written at the end of the note', () => {
    expect(edit(insertFootnote, 'A fact| here.\n')).toBe('A fact[^1] here.\n\n[^1]: |\n');
    expect(edit(insertFootnote, 'A[^1] fact|\n\n[^1]: one')).toBe('A[^1] fact[^2]\n\n[^1]: one\n[^2]: |');
    expect(edit(insertFootnote, '|')).toBe('[^1]\n\n[^1]: |');
  });
});

describe('clearing the formatting', () => {
  it('removes the marks in the selection only', () => {
    expect(run(clearFormatting, '**a** *b* ~~c~~ ==d== `e`', 0, 25).doc).toBe('a b c d e');
    expect(run(clearFormatting, '**a** and **b**', 0, 5).doc).toBe('a and **b**');
    expect(run(clearFormatting, '***a***', 0, 7).doc).toBe('a');
  });
  it('leaves links and plain text alone', () => {
    expect(run(clearFormatting, 'plain [**a**](b)', 0, 16).doc).toBe('plain [a](b)');
    expect(run(clearFormatting, 'plain', 0, 5).ok).toBe(false);
    expect(run(clearFormatting, '**a**', 2).ok).toBe(false);
  });
});
