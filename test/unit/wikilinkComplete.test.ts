import { describe, expect, it } from 'vitest';
import { findHeading, parseHeadings } from '../../src/webview/markdown/headings';
import { headingLinkText } from '../../src/webview/editor/wikilinkComplete';

describe('heading links', () => {
  it('leave out what would end or change the link, and still find the heading', () => {
    const lines = ['# A [link](x) | b', '## C# x^2 ^block-id', '## a::b %% c', '## **Bold** `code`', '## 你好：世界'];
    const headings = parseHeadings(lines);
    const texts = headings.map(headingLinkText);
    expect(texts).toEqual(['A link b', 'C x 2', 'a :b c', 'Bold code', '你好：世界']);
    texts.forEach((text, i) => {
      expect(text).not.toMatch(/[[\]|#^]/);
      expect(findHeading(headings, text), text).toBe(i);
    });
  });
});
