// Diagrams and images take up their final height only after the editor has scrolled to
// a search match, and may push it out of view again. Until the user does something
// else, the match is followed.
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';

/** Distance kept from the edges of the editor when scrolling to a match. */
export const MATCH_MARGIN = 80;

export const followMatch = ViewPlugin.fromClass(
  class {
    private pos = -1;

    constructor(private readonly view: EditorView) {
      for (const type of ['wheel', 'pointerdown', 'keydown'] as const) view.scrollDOM.addEventListener(type, this.release, { passive: true });
    }

    private readonly release = () => (this.pos = -1);

    update(u: ViewUpdate) {
      if (u.transactions.some((tr) => tr.isUserEvent('select.search') || tr.isUserEvent('input.replace'))) this.pos = u.state.selection.main.from;
      else if (u.docChanged || u.selectionSet) this.pos = -1;
      if (this.pos >= 0 && u.heightChanged) this.view.requestMeasure({ key: this, read: () => this.hidden(), write: (hidden) => hidden && this.scroll() });
    }

    private hidden(): boolean {
      if (this.pos < 0) return false;
      const top = this.view.lineBlockAt(this.pos).top + this.view.documentTop;
      const box = this.view.scrollDOM.getBoundingClientRect();
      return top < box.top || top > box.bottom - MATCH_MARGIN;
    }

    private scroll() {
      // Not during the measure phase itself.
      queueMicrotask(() => {
        if (this.pos >= 0) this.view.dispatch({ effects: EditorView.scrollIntoView(this.pos, { y: 'center' }) });
      });
    }

    destroy() {
      for (const type of ['wheel', 'pointerdown', 'keydown'] as const) this.view.scrollDOM.removeEventListener(type, this.release);
    }
  },
);
