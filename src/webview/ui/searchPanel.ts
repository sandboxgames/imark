// Find and replace in the editor: @codemirror/search with our own find bar.
import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  search,
  type SearchQuery,
  setSearchQuery,
} from '@codemirror/search';
import type { Extension } from '@codemirror/state';
import { EditorView, runScopeHandlers, type Command, type Panel, type ViewUpdate } from '@codemirror/view';
import { followMatch, MATCH_MARGIN } from '../editor/followMatch';
import { FindBar, MAX_MATCHES } from './findBar';

/** Whether the replace row was open the last time, for every editor of this page. */
let replaceShown = false;

export function searchPanel(): Extension {
  return [
    search({
      top: true,
      createPanel: (view) => new SearchPanel(view),
      scrollToMatch: (range) => EditorView.scrollIntoView(range, { y: 'nearest', yMargin: MATCH_MARGIN }),
    }),
    followMatch,
  ];
}

/** Open the bar with the replace row. */
export const openReplacePanel: Command = (view) => {
  replaceShown = true;
  openSearchPanel(view);
  view.dom.querySelector<HTMLElement & { imarkPanel?: SearchPanel }>('.document-search-container')?.imarkPanel?.bar.showReplace(true);
  return true;
};

class SearchPanel implements Panel {
  readonly dom: HTMLElement;
  readonly top = true;
  readonly bar: FindBar;
  private query: SearchQuery;
  /** Where searching starts while text is typed, so that the match does not wander off. */
  private start: number;
  private typing = false;
  private timer: number | undefined;

  constructor(private readonly view: EditorView) {
    this.query = getSearchQuery(view.state);
    this.start = view.state.selection.main.from;
    const run = (command: Command) => () => {
      command(view);
      this.scheduleCount(0);
    };
    this.bar = new FindBar({
      query: this.query,
      onChange: (query, searched) => {
        view.dispatch({ effects: setSearchQuery.of(query) });
        if (searched) this.goToMatch();
      },
      onNext: run(findNext),
      onPrevious: run(findPrevious),
      onClose: () => closeSearchPanel(view),
      replace: { shown: replaceShown, onToggle: (shown) => (replaceShown = shown), onReplace: run(replaceNext), onReplaceAll: run(replaceAll) },
    });
    this.bar.find.setAttribute('main-field', 'true'); // focused by openSearchPanel
    this.dom = this.bar.el;
    (this.dom as HTMLElement & { imarkPanel?: SearchPanel }).imarkPanel = this;
    this.dom.addEventListener('keydown', (e) => {
      if (e.isComposing || !runScopeHandlers(view, e, 'search-panel')) return;
      e.preventDefault();
      e.stopPropagation();
    });
    this.scheduleCount(0);
  }

  mount(): void {
    this.bar.find.select();
  }

  update(u: ViewUpdate): void {
    const query = getSearchQuery(u.state);
    const changed = !query.eq(this.query);
    if (changed) {
      this.query = query;
      this.bar.setQuery(query);
    }
    if (u.selectionSet && !this.typing) this.start = u.state.selection.main.from;
    if (changed || u.docChanged || u.selectionSet) this.scheduleCount(changed ? 0 : 60);
  }

  destroy(): void {
    window.clearTimeout(this.timer);
  }

  /** Select the first match at or after the position where the search began. */
  private goToMatch() {
    const { state } = this.view;
    if (!this.query.valid) return;
    let match = this.query.getCursor(state, this.start).next();
    if (match.done) match = this.query.getCursor(state).next();
    if (match.done) return;
    const { from, to } = match.value;
    this.typing = true;
    this.view.dispatch({ selection: { anchor: from, head: to }, effects: EditorView.scrollIntoView(from, { y: 'nearest', yMargin: MATCH_MARGIN }), userEvent: 'select.search' });
    this.typing = false;
  }

  private scheduleCount(delay: number) {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.updateCount(), delay);
  }

  private updateCount() {
    const { state } = this.view;
    let total = 0;
    let current = 0;
    if (this.query.valid) {
      const { from, to } = state.selection.main;
      const matches = this.query.getCursor(state);
      for (let m = matches.next(); !m.done && total < MAX_MATCHES; m = matches.next()) {
        total++;
        if (m.value.from === from && m.value.to === to) current = total;
      }
    }
    this.bar.showCount(total, current);
  }
}
