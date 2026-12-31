// Brief highlight of a line after jumping to it (Obsidian's `.is-flashing`).
import { StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';

const setFlash = StateEffect.define<number | null>({ map: (pos, changes) => (pos === null ? null : changes.mapPos(pos)) });

export const flashField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    let next = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setFlash)) next = e.value === null ? Decoration.none : Decoration.set(Decoration.line({ class: 'is-flashing' }).range(tr.state.doc.lineAt(e.value).from));
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const timers = new WeakMap<EditorView, number>();

/** Effect that highlights the line at `pos`; the highlight is removed again after a moment. */
export function flashLine(view: EditorView, pos: number): StateEffect<number | null> {
  window.clearTimeout(timers.get(view));
  timers.set(
    view,
    window.setTimeout(() => view.dispatch({ effects: setFlash.of(null) }), 1500),
  );
  return setFlash.of(pos);
}
