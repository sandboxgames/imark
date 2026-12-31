// The find bar (with Obsidian's class names) shown above the editor and above the
// reading view. It only knows its own controls; searching is up to its owner.
import { SearchQuery } from '@codemirror/search';
import { t, type MessageKey } from '../i18n';
import { h, iconButton, type IconButton } from './dom';

/** Matches are counted up to this number. */
export const MAX_MATCHES = 9999;

type Flag = 'caseSensitive' | 'wholeWord' | 'regexp';

export interface FindBarOptions {
  query: SearchQuery;
  /** The user has changed the text, an option or (`searched` is false then) the replacement. */
  onChange(query: SearchQuery, searched: boolean): void;
  onNext(): void;
  onPrevious(): void;
  onClose(): void;
  /** Adds a row for replacing, which can be hidden. */
  replace?: { shown: boolean; onToggle(shown: boolean): void; onReplace(): void; onReplaceAll(): void };
}

export class FindBar {
  readonly el: HTMLElement;
  readonly find = h('input');
  private readonly replace = h('input');
  private readonly count = h('div', 'document-search-count');
  private readonly flags: Record<Flag, IconButton>;
  private readonly toggle: IconButton | null = null;
  private query: SearchQuery;

  constructor(private readonly opts: FindBarOptions) {
    const { replace } = opts;
    this.query = opts.query;
    this.field(this.find, 'search.find', 'document-search-input-field');
    this.field(this.replace, 'search.replace', 'document-replace-input-field');
    this.count.setAttribute('role', 'status');

    const flag = (name: Flag, icon: string, label: MessageKey) =>
      iconButton({ icon, label: t(label), cls: 'imark-search-flag', pressed: false, onClick: () => this.commit({ [name]: !this.query[name] }, true) });
    this.flags = {
      caseSensitive: flag('caseSensitive', 'case-sensitive', 'search.case'),
      wholeWord: flag('wholeWord', 'whole-word', 'search.word'),
      regexp: flag('regexp', 'regex', 'search.regexp'),
    };
    const button = (icon: string, label: MessageKey, run: () => void) => iconButton({ icon, label: t(label), cls: 'document-search-button', onClick: run }).el;

    const rows = h(
      'div',
      'imark-search-rows',
      h(
        'div',
        'document-search',
        h('div', 'search-input-container document-search-input', this.find, this.count, this.flags.caseSensitive.el, this.flags.wholeWord.el, this.flags.regexp.el),
        h(
          'div',
          'document-search-buttons',
          button('chevron-up', 'search.previous', () => opts.onPrevious()),
          button('chevron-down', 'search.next', () => opts.onNext()),
          button('x', 'search.close', () => opts.onClose()),
        ),
      ),
    );
    this.el = h('div', 'document-search-container', rows);
    this.el.setAttribute('role', 'search');
    if (replace) {
      let shown = replace.shown;
      this.toggle = iconButton({
        icon: 'chevron-right',
        label: t('search.toggleReplace'),
        cls: 'imark-search-toggle',
        onClick: () => {
          shown = !this.el.classList.contains('mod-replace-mode');
          this.showReplace(shown);
          (shown ? this.replace : this.find).focus();
          replace.onToggle(shown);
        },
      });
      this.el.prepend(this.toggle.el);
      rows.append(
        h(
          'div',
          'document-replace',
          h('div', 'search-input-container document-replace-input', this.replace),
          h('div', 'document-search-buttons', button('replace', 'search.replaceOne', () => replace.onReplace()), button('replace-all', 'search.replaceAll', () => replace.onReplaceAll())),
        ),
      );
      this.showReplace(shown);
    }
    this.el.addEventListener('keydown', (e) => this.onKeyDown(e));
    this.show();
  }

  /** Show a query that was changed elsewhere. */
  setQuery(query: SearchQuery): void {
    this.query = query;
    this.show();
  }

  showReplace(shown: boolean): void {
    this.el.classList.toggle('mod-replace-mode', shown);
    this.toggle?.set({ icon: shown ? 'chevron-down' : 'chevron-right' });
    this.toggle?.el.setAttribute('aria-expanded', String(shown));
  }

  /** `current` is the number of the selected match, or 0. */
  showCount(total: number, current: number): void {
    const searched = this.find.value !== '';
    this.el.classList.toggle('mod-no-match', searched && !total);
    if (!searched) this.count.textContent = '';
    else if (current) this.count.textContent = t('search.count', { current, total });
    else if (total < 2) this.count.textContent = t(total ? 'search.one' : 'search.none');
    else this.count.textContent = t('search.total', { total: total < MAX_MATCHES ? total : `${total}+` });
  }

  private field(input: HTMLInputElement, label: MessageKey, cls: string) {
    input.type = 'text';
    input.className = cls;
    input.placeholder = t(label);
    input.setAttribute('aria-label', t(label));
    input.spellcheck = false;
    input.autocomplete = 'off';
    const changed = (e: Event) => {
      // Half-typed Chinese or Japanese text is not searched for.
      if (!(e as InputEvent).isComposing) this.commit({}, input === this.find);
    };
    input.addEventListener('input', changed);
    input.addEventListener('compositionend', changed);
  }

  /** Take over the controls' state, with `change` applied, as the query. */
  private commit(change: Partial<Record<Flag, boolean>>, searched: boolean) {
    const { caseSensitive, wholeWord, regexp } = { ...this.query, ...change } as Record<Flag, boolean>;
    const query = new SearchQuery({ search: this.find.value, replace: this.replace.value, caseSensitive, wholeWord, regexp, literal: !regexp });
    if (query.eq(this.query)) return;
    this.query = query;
    this.show();
    this.opts.onChange(query, searched);
  }

  private show() {
    const q = this.query;
    if (this.find.value !== q.search) this.find.value = q.search;
    if (this.replace.value !== q.replace) this.replace.value = q.replace;
    this.flags.caseSensitive.set({ pressed: q.caseSensitive });
    this.flags.wholeWord.set({ pressed: q.wholeWord });
    this.flags.regexp.set({ pressed: q.regexp });
  }

  private onKeyDown(e: KeyboardEvent) {
    if (e.isComposing || e.key !== 'Enter' || (e.target !== this.find && e.target !== this.replace)) return;
    e.preventDefault();
    const { replace } = this.opts;
    if (e.target === this.find) e.shiftKey ? this.opts.onPrevious() : this.opts.onNext();
    else e.metaKey || e.ctrlKey ? replace?.onReplaceAll() : replace?.onReplace();
  }
}
