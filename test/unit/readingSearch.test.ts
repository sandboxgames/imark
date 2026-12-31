// @vitest-environment jsdom
import { SearchQuery } from '@codemirror/search';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findMatches, plainTextOf, ReadingSearch } from '../../src/webview/render/readingSearch';

const page = (html: string) => {
  const el = document.createElement('div');
  el.innerHTML = html;
  return el;
};
const found = (html: string, query: ConstructorParameters<typeof SearchQuery>[0]) => {
  const text = plainTextOf(page(html));
  return findMatches(text, new SearchQuery(query)).map(({ from, to }) => text.text.slice(from, to));
};

describe('plainTextOf', () => {
  it('separates blocks, but not the parts of a paragraph', () => {
    expect(plainTextOf(page('<h1>One</h1><p>a <b>bo</b>ld <a>word</a></p><ul><li>x</li><li>y</li></ul>')).text).toBe('One\na bold word\nx\ny');
    expect(plainTextOf(page('<table><tr><td>a</td><td>b</td></tr></table>')).text).toBe('a\nb');
  });

  it('leaves out what is not read', () => {
    expect(plainTextOf(page('<p>a<button>Copy</button><span class="katex-mathml">x^2</span><style>p{}</style>b</p>')).text).toBe('ab');
  });

  it('keeps line breaks in code only', () => {
    expect(plainTextOf(page('<p>one\ntwo<br>three</p><pre><code>a\n\tb</code></pre>')).text).toBe('one two\nthree\na\n\tb');
  });

  it('knows where each piece of text begins', () => {
    const { text, pieces } = plainTextOf(page('<p>a <b>bold</b> word</p><p>end</p>'));
    for (const { node, from } of pieces) expect(text.slice(from, from + node.length)).toBe(node.data);
    expect(pieces).toHaveLength(4);
  });
});

describe('findMatches', () => {
  it('finds text across formatting, but not across blocks', () => {
    expect(found('<p>half <i>bo</i>ld</p>', { search: 'half bold' })).toEqual(['half bold']);
    expect(found('<p>half</p><p>bold</p>', { search: 'half bold' })).toEqual([]);
    expect(found('<p>half</p><p>bold</p>', { search: 'halfbold' })).toEqual([]);
  });

  it('knows the options of the find bar', () => {
    const html = '<p>Note, note and notes</p>';
    expect(found(html, { search: 'note' })).toEqual(['Note', 'note', 'note']);
    expect(found(html, { search: 'note', caseSensitive: true })).toEqual(['note', 'note']);
    expect(found(html, { search: 'note', wholeWord: true })).toEqual(['Note', 'note']);
    expect(found(html, { search: 'n\\w+s', regexp: true })).toEqual(['notes']);
  });

  it('finds nothing with an unfinished expression or an empty match', () => {
    expect(found('<p>aab</p>', { search: '(', regexp: true })).toEqual([]);
    expect(found('<p>baab</p>', { search: 'a*', regexp: true })).toEqual(['aa']);
    expect(found('<p>aab</p>', { search: '' })).toEqual([]);
  });
});

describe('ReadingSearch', () => {
  let view: HTMLElement;
  let scroller: HTMLElement;
  let sizer: HTMLElement;
  let search: ReadingSearch;
  let shared: SearchQuery;
  const reveal = vi.fn();
  const input = () => view.querySelector<HTMLInputElement>('.document-search-input input')!;
  const count = () => view.querySelector('.document-search-count')!.textContent;
  const type = (text: string) => {
    input().value = text;
    input().dispatchEvent(new Event('input', { bubbles: true }));
  };
  const press = (key: string, init: KeyboardEventInit = {}) => search.onKeyDown(new KeyboardEvent('keydown', { key, ...init }));
  const selected = () => document.getSelection()!.toString();

  beforeEach(() => {
    // jsdom does no layout
    Range.prototype.getBoundingClientRect = () => ({ top: 10, bottom: 20, left: 0, right: 10, width: 10, height: 10, x: 0, y: 10 }) as DOMRect;
    reveal.mockClear();
    shared = new SearchQuery({ search: '' });
    sizer = page('<h1>Birds</h1><p>A bird, two birds.</p><p>No b<b>ir</b>d here.</p>');
    scroller = document.createElement('div');
    scroller.tabIndex = -1;
    scroller.append(sizer);
    view = document.createElement('div');
    view.append(scroller);
    document.body.replaceChildren(view);
    document.getSelection()!.removeAllRanges();
    search = new ReadingSearch({ view, scroller, sizer, getQuery: () => shared, setQuery: (query) => (shared = query), reveal });
  });
  afterEach(() => search.close());

  it('puts the bar above the note and focuses it', () => {
    expect(search.isOpen).toBe(false);
    search.open();
    expect(search.isOpen).toBe(true);
    expect(view.firstElementChild!.className).toBe('imark-find-panel');
    expect(document.activeElement).toBe(input());
    search.open();
    expect(view.querySelectorAll('.imark-find-panel')).toHaveLength(1);
  });

  it('goes from match to match and round again', () => {
    search.open();
    type('bird');
    expect(count()).toBe('1 / 4');
    expect(press('F3')).toBe(true);
    expect(count()).toBe('2 / 4');
    press('g', { metaKey: true });
    press('g', { ctrlKey: true });
    expect(count()).toBe('4 / 4');
    press('F3');
    expect(count()).toBe('1 / 4');
    press('F3', { shiftKey: true });
    expect(count()).toBe('4 / 4');
    expect(reveal).toHaveBeenCalledTimes(6);
  });

  it('shares the query with the editor', () => {
    shared = new SearchQuery({ search: 'two' });
    search.open();
    expect(input().value).toBe('two');
    type('here');
    expect(shared.search).toBe('here');
  });

  it('says so when there is no match', () => {
    search.open();
    type('fish');
    expect(count()).toBe('No results');
    expect(view.querySelector('.mod-no-match')).not.toBeNull();
    type('');
    expect(count()).toBe('');
  });

  it('leaves the match selected when it is closed', () => {
    search.open();
    type('bird here');
    expect(press('Escape')).toBe(true);
    expect(search.isOpen).toBe(false);
    expect(view.querySelector('.imark-find-panel')).toBeNull();
    expect(selected()).toBe('bird here');
    expect(document.activeElement).toBe(scroller);
    expect(press('Escape')).toBe(false);
  });

  it('searches for the selected text', () => {
    const node = sizer.querySelector('p')!.firstChild!;
    document.getSelection()!.setBaseAndExtent(node, 8, node, 11);
    search.open();
    expect(input().value).toBe('two');
    expect(count()).toBe('1 / 1');
  });

  it('counts again when the note changes', async () => {
    search.open();
    type('bird');
    press('F3');
    sizer.append(page('<p>A late bird.</p>').firstChild!);
    await vi.waitFor(() => expect(count()).toBe('2 / 5'));
    sizer.replaceChildren(...page('<p>One bird.</p>').childNodes);
    await vi.waitFor(() => expect(count()).toBe('1 result'));
  });
});
