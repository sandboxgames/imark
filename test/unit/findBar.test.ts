// @vitest-environment jsdom
import { SearchQuery } from '@codemirror/search';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FindBar, MAX_MATCHES } from '../../src/webview/ui/findBar';

describe('FindBar', () => {
  const on = { onChange: vi.fn(), onNext: vi.fn(), onPrevious: vi.fn(), onClose: vi.fn() };
  const replace = { shown: false, onToggle: vi.fn(), onReplace: vi.fn(), onReplaceAll: vi.fn() };
  let bar: FindBar;
  const button = (label: string) => bar.el.querySelector<HTMLElement>(`[aria-label^="${label}"]`)!;
  const input = (label: string) => button(label) as HTMLInputElement;
  const type = (field: HTMLInputElement, text: string, init: InputEventInit = {}) => {
    field.value = text;
    field.dispatchEvent(new InputEvent('input', { bubbles: true, ...init }));
  };
  const enter = (field: HTMLInputElement, init: KeyboardEventInit = {}) => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init }));
  const last = () => on.onChange.mock.lastCall as [SearchQuery, boolean];

  beforeEach(() => {
    vi.clearAllMocks();
    bar = new FindBar({ query: new SearchQuery({ search: 'a' }), ...on, replace });
    document.body.replaceChildren(bar.el);
  });

  it('reports changes of the text and of the options', () => {
    expect(bar.find.value).toBe('a');
    type(bar.find, 'ab');
    expect(last()[0]).toMatchObject({ search: 'ab', caseSensitive: false, literal: true });
    expect(last()[1]).toBe(true);
    const flags = [...bar.el.querySelectorAll<HTMLElement>('.imark-search-flag')];
    flags[0].click();
    expect(last()[0].caseSensitive).toBe(true);
    expect(flags[0].getAttribute('aria-pressed')).toBe('true');
    flags[2].click();
    expect(last()[0]).toMatchObject({ regexp: true, literal: false, caseSensitive: true });
    expect(on.onChange).toHaveBeenCalledTimes(3);
  });

  it('waits for half-typed Chinese text', () => {
    type(bar.find, 'ni', { isComposing: true });
    expect(on.onChange).not.toHaveBeenCalled();
    bar.find.value = '你';
    bar.find.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    expect(last()[0].search).toBe('你');
    enter(bar.find, { isComposing: true });
    expect(on.onNext).not.toHaveBeenCalled();
  });

  it('steps with Enter and replaces in the second row', () => {
    enter(bar.find);
    enter(bar.find, { shiftKey: true });
    expect([on.onNext.mock.calls.length, on.onPrevious.mock.calls.length]).toEqual([1, 1]);
    const field = bar.el.querySelector<HTMLInputElement>('.document-replace-input input')!;
    type(field, 'b');
    expect(last()[0].replace).toBe('b');
    expect(last()[1]).toBe(false);
    enter(field);
    enter(field, { metaKey: true });
    expect([replace.onReplace.mock.calls.length, replace.onReplaceAll.mock.calls.length]).toEqual([1, 1]);
  });

  it('shows and hides the row for replacing', () => {
    const toggle = bar.el.querySelector<HTMLElement>('.imark-search-toggle')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    expect(bar.el.classList.contains('mod-replace-mode')).toBe(true);
    expect(replace.onToggle).toHaveBeenLastCalledWith(true);
    toggle.click();
    expect(replace.onToggle).toHaveBeenLastCalledWith(false);
    const plain = new FindBar({ query: new SearchQuery({ search: '' }), ...on });
    expect(plain.el.querySelector('.document-replace, .imark-search-toggle')).toBeNull();
  });

  it('counts the matches', () => {
    const count = () => bar.el.querySelector('.document-search-count')!.textContent;
    bar.showCount(3, 2);
    expect(count()).toBe('2 / 3');
    bar.showCount(3, 0);
    expect(count()).toBe('3 results');
    bar.showCount(1, 0);
    expect(count()).toBe('1 result');
    bar.showCount(MAX_MATCHES, 0);
    expect(count()).toBe('9999+ results');
    bar.showCount(0, 0);
    expect(count()).toBe('No results');
    bar.setQuery(new SearchQuery({ search: '' }));
    bar.showCount(0, 0);
    expect(count()).toBe('');
  });
});
