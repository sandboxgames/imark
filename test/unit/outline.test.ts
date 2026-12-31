// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHeadings } from '../../src/webview/markdown/headings';
import { createOutline, DEFAULT_WIDTH, type OutlineHandle } from '../../src/webview/ui/outline';

const NOTE = ['# Guide', '## Install', '### macOS', '### Windows', '## Use', '# Appendix'];
const headings = (lines = NOTE) => parseHeadings(lines);

let outline: OutlineHandle;
const opts = { width: 260, onSelect: vi.fn(), onClose: vi.fn(), onResize: vi.fn() };

/** Rows that are not hidden inside a collapsed branch. */
const rows = () => [...outline.el.querySelectorAll<HTMLElement>('.tree-item-self')].filter((el) => !el.parentElement!.parentElement!.closest('.tree-item.is-collapsed'));
const labels = () => rows().map((el) => el.querySelector('.tree-item-inner')!.textContent);
const row = (label: string) => rows().find((el) => el.querySelector('.tree-item-inner')!.textContent === label)!;
const active = () => outline.el.querySelector('.is-active .tree-item-inner')?.textContent;
const key = (el: HTMLElement, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const filter = (text: string) => {
  const input = outline.el.querySelector('input')!;
  input.value = text;
  input.dispatchEvent(new Event('input'));
};

describe('outline', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    outline = createOutline(opts);
    document.body.appendChild(outline.el);
    outline.setHeadings(headings());
  });
  afterEach(() => outline.el.remove());

  it('shows the headings as a tree', () => {
    expect(labels()).toEqual(['Guide', 'Install', 'macOS', 'Windows', 'Use', 'Appendix']);
    expect(row('macOS').getAttribute('aria-level')).toBe('3');
    expect(row('macOS').closest('.tree-item-children')!.parentElement).toBe(row('Install').parentElement);
    row('Use').click();
    expect(opts.onSelect).toHaveBeenLastCalledWith(4);
  });

  it('collapses a branch and marks its nearest visible ancestor', () => {
    outline.setActive(2);
    expect(active()).toBe('macOS');
    row('Install').querySelector<HTMLElement>('.collapse-icon')!.click();
    expect(labels()).toEqual(['Guide', 'Install', 'Use', 'Appendix']);
    expect(active()).toBe('Install');
    expect(opts.onSelect).not.toHaveBeenCalled();
  });

  it('stays collapsed while headings are edited', () => {
    row('Install').querySelector<HTMLElement>('.collapse-icon')!.click();
    outline.setHeadings(headings(['# Guide', '## Install it', '### macOS', '### Windows', '## Use', '# Appendix']));
    expect(labels()).toEqual(['Guide', 'Install it', 'Use', 'Appendix']);
    outline.setHeadings(headings(['# Guide', '## Install it', '### macOS', '### Windows', '## Use', '## New', '# Appendix']));
    expect(labels()).toEqual(['Guide', 'Install it', 'Use', 'New', 'Appendix']);
  });

  it('filters headings and keeps their parents visible', () => {
    row('Install').querySelector<HTMLElement>('.collapse-icon')!.click();
    filter('WIN');
    expect(labels()).toEqual(['Guide', 'Install', 'Windows']);
    expect(outline.el.querySelector('.search-result-file-matched-text')!.textContent).toBe('Win');
    filter('nothing like this');
    expect(rows()).toHaveLength(0);
    expect(outline.el.querySelector<HTMLElement>('.pane-empty')!.style.display).toBe('');
    filter('');
    expect(labels()).toEqual(['Guide', 'Install', 'Use', 'Appendix']);
  });

  it('is used with the keyboard', () => {
    row('Guide').focus();
    key(row('Guide'), 'ArrowDown');
    expect(document.activeElement).toBe(row('Install'));
    key(row('Install'), 'ArrowLeft');
    expect(labels()).not.toContain('macOS');
    key(row('Install'), 'ArrowRight');
    key(row('Install'), 'ArrowRight');
    expect(document.activeElement).toBe(row('macOS'));
    key(row('macOS'), 'ArrowLeft');
    expect(document.activeElement).toBe(row('Install'));
    key(row('Install'), 'End');
    key(row('Appendix'), 'Enter');
    expect(opts.onSelect).toHaveBeenLastCalledWith(5);
  });

  it('says so when the note has no headings', () => {
    outline.setHeadings([]);
    expect(rows()).toHaveLength(0);
    expect(outline.el.querySelector('.pane-empty')!.textContent).not.toBe('');
    expect(outline.el.querySelector<HTMLElement>('.search-input-container')!.style.display).toBe('none');
  });

  it('is resized with the keyboard and reset with a double click', () => {
    const handle = outline.el.querySelector<HTMLElement>('.workspace-leaf-resize-handle')!;
    key(handle, 'ArrowLeft');
    expect(opts.onResize).toHaveBeenLastCalledWith(276);
    handle.dispatchEvent(new MouseEvent('dblclick'));
    expect(opts.onResize).toHaveBeenLastCalledWith(DEFAULT_WIDTH);
  });

  it('is closed with its button', () => {
    outline.el.querySelectorAll<HTMLElement>('.nav-action-button')[1].click();
    expect(opts.onClose).toHaveBeenCalledOnce();
  });
});
