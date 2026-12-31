// Moving between the text and the cells of a table with the keyboard, and inserting
// tables. (Leaving a table again is handled by the table itself, see tableEditor.ts.)
import type { EditorState } from '@codemirror/state';
import { EditorView, type Command, type KeyBinding } from '@codemirror/view';
import { blockWidgetsField } from './blockWidgets';
import { insertTableSource } from './commands';
import type { TableController } from './tableEditor';
import type { TableDom } from './widgets';

/** The drawn table that starts at `from`. */
function tableAt(view: EditorView, from: number): TableController | null {
  for (const el of view.contentDOM.querySelectorAll<TableDom>('.cm-table-widget')) {
    if (el.imarkTable && view.posAtDOM(el) === from) return el.imarkTable;
  }
  return null;
}

/** The first table between two positions that belong to different lines. */
function tableBetween(view: EditorView, a: number, b: number): TableController | null {
  let start = -1;
  view.state.field(blockWidgetsField).atomic.between(Math.min(a, b), Math.max(a, b), (from, to) => {
    if (from < Math.min(a, b) || to > Math.max(a, b)) return;
    start = from;
    return false;
  });
  return start < 0 ? null : tableAt(view, start);
}

/** Where the table that a line (one-based) belongs to starts, or -1. */
function tableOnLine(state: EditorState, line: number): number {
  let start = -1;
  if (line < 1 || line > state.doc.lines) return start;
  const { from, to } = state.doc.line(line);
  state.field(blockWidgetsField).atomic.between(from, to, (tableFrom) => {
    start = tableFrom;
    return false;
  });
  return start;
}

/** Arrow keys that would jump over a table go into it instead. */
const enter =
  (move: 'up' | 'down' | 'left' | 'right'): Command =>
  (view) => {
    const { ranges, main } = view.state.selection;
    if (ranges.length > 1 || !main.empty) return false;
    const forward = move === 'down' || move === 'right';
    const vertical = move === 'up' || move === 'down';
    const next = vertical ? view.moveVertically(main, forward) : view.moveByChar(main, forward);
    const table = tableBetween(view, main.head, next.head);
    if (!table) return false;
    const x = vertical ? view.coordsAtPos(main.head)?.left : undefined;
    table.enter(forward ? 'start' : 'end', x);
    return true;
  };

/** Deleting the line break next to a table would add the text to its last or first row. */
const deleteNextTo =
  (forward: boolean): Command =>
  (view) => {
    const { ranges, main } = view.state.selection;
    if (ranges.length > 1 || !main.empty) return false;
    const { doc } = view.state;
    const line = doc.lineAt(main.head);
    if (main.head !== (forward ? line.to : line.from)) return false;
    const other = forward ? line.number + 1 : line.number - 1;
    const start = tableOnLine(view.state, other);
    const table = start < 0 ? null : tableAt(view, start);
    if (!table) return false;
    if (!line.length && doc.lines > 1) {
      // The empty line itself goes.
      const change = forward ? { from: line.from, to: Math.min(doc.length, line.to + 1) } : { from: line.from - 1, to: line.to };
      view.dispatch({ changes: change, userEvent: forward ? 'delete.forward' : 'delete.backward' });
    }
    table.enter(forward ? 'start' : 'end');
    return true;
  };

/**
 * Text right below a table would become another row of it: when typing starts on the
 * empty line there, a blank line is kept in between. This happens on `keydown`, so that
 * an input method finds the cursor in its final place.
 */
export const textBelowTable = EditorView.domEventHandlers({
  keydown(e, view) {
    const typing = e.keyCode === 229 || (e.key.length === 1 && !e.ctrlKey && !e.metaKey);
    if (!typing || e.isComposing || e.key === '|' || e.key === ' ') return false;
    const { ranges, main } = view.state.selection;
    if (ranges.length > 1 || !main.empty) return false;
    const line = view.state.doc.lineAt(main.head);
    if (line.text.trim() || tableOnLine(view.state, line.number - 1) < 0) return false;
    view.dispatch({ changes: { from: line.from, insert: '\n' }, selection: { anchor: main.head + 1 }, userEvent: 'input' });
    return false;
  },
});

export const tableKeys: KeyBinding[] = [
  { key: 'ArrowDown', run: enter('down') },
  { key: 'ArrowUp', run: enter('up') },
  { key: 'ArrowRight', run: enter('right') },
  { key: 'ArrowLeft', run: enter('left') },
  { key: 'Backspace', run: deleteNextTo(false) },
  { key: 'Delete', run: deleteNextTo(true) },
];

/** Insert an empty table and start typing in its first cell. */
export const insertTable: Command = (view) => {
  insertTableSource(view);
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  // In live preview the table is drawn once the cursor has left its source.
  const end = view.state.doc.line(Math.min(view.state.doc.lines, line.number + 2)).to;
  const cursor = view.state.selection;
  view.dispatch({ selection: { anchor: end } });
  const table = tableAt(view, line.from);
  if (table) table.enter('start');
  else view.dispatch({ selection: cursor });
  return true;
};
