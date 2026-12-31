// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LinkResolver } from '../../src/webview/links';
import { parseHeadings } from '../../src/webview/markdown/headings';
import { renderMarkdown } from '../../src/webview/render/markdownIt';
import { ReadingBlocks } from '../../src/webview/render/readingBlocks';

const NOTE = ['# One', '', 'text', '', '## Two', '', '- a', '- b', '', '# Three', '', 'end', '', '# Empty'].join('\n');
const resolver = new LinkResolver([{ fsPath: '/v', webviewUri: 'https://res/v' }], { fsPath: '/v/a.md', title: 'a', root: 0, path: 'a.md' }, []);

let sizer: HTMLElement;
let blocks: ReadingBlocks;
const onChange = vi.fn();
const render = (note: string) => {
  sizer.innerHTML = renderMarkdown(note, { resolver });
  const lines = note.split('\n');
  blocks.refresh(parseHeadings(lines), lines.length);
};
const shown = () => [...sizer.children].filter((el) => !el.classList.contains('imark-folded')).map((el) => el.textContent!.trim().replace(/\s+/g, ' '));
const arrow = (heading: string) => [...sizer.querySelectorAll('h1, h2')].find((el) => el.textContent!.includes(heading))!.querySelector<HTMLElement>('.heading-collapse-indicator');

describe('folding in the reading view', () => {
  beforeEach(() => {
    onChange.mockClear();
    sizer = document.createElement('div');
    const scroller = document.createElement('div');
    scroller.appendChild(sizer);
    blocks = new ReadingBlocks(scroller, sizer, onChange);
    render(NOTE);
  });

  it('hides a section with its subsections and shows it again', () => {
    expect(shown()).toEqual(['One', 'text', 'Two', 'a b', 'Three', 'end', 'Empty']);
    arrow('One')!.click();
    expect(shown()).toEqual(['One', 'Three', 'end', 'Empty']);
    expect(blocks.hasFolds()).toBe(true);
    expect(onChange).toHaveBeenCalledOnce();
    arrow('One')!.click();
    expect(shown()).toHaveLength(7);
  });

  it('offers nothing to fold where a section is empty', () => {
    expect(arrow('Empty')).toBeNull();
    expect(arrow('Two')).not.toBeNull();
  });

  it('keeps folds when the note is rendered again', () => {
    arrow('Two')!.click();
    render(`intro\n\n${NOTE}`);
    expect(shown()).toEqual(['intro', 'One', 'text', 'Two', 'Three', 'end', 'Empty']);
  });

  it('folds and unfolds everything', () => {
    blocks.foldAll(true);
    expect(shown()).toEqual(['One', 'Three', 'Empty']);
    blocks.foldAll(false);
    expect(shown()).toHaveLength(7);
    expect(blocks.hasFolds()).toBe(false);
  });

  it('unfolds what hides the line it scrolls to', () => {
    blocks.foldAll(true);
    blocks.scrollToLine(6, 0);
    expect(shown()).toEqual(['One', 'text', 'Two', 'a b', 'Three', 'Empty']);
  });
});
