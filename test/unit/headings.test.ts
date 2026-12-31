import { Text } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { findHeading, headingAtLine, headingsOf, parseHeadings, plainText, sectionEndLine, slugify } from '../../src/webview/markdown/headings';

const parse = (src: string) => parseHeadings(src.split('\n'));
const brief = (src: string) => parse(src).map((h) => `${h.level}:${h.text}@${h.line}`);

describe('parseHeadings', () => {
  it('finds ATX headings with levels, lines and offsets', () => {
    const src = '# One\n\ntext\n\n## Two ##\n### Three';
    expect(brief(src)).toEqual(['1:One@0', '2:Two@4', '3:Three@5']);
    for (const h of parse(src)) expect(src.slice(h.from, h.to)).toBe(src.split('\n')[h.line]);
  });

  it('needs a space after the marks and at most three spaces before them', () => {
    expect(brief('#tag\n####### seven\n    # code\n   # ok\n\t# tab')).toEqual(['1:ok@3']);
  });

  it('supports setext headings but not rules, lists or table delimiters', () => {
    expect(brief('Title\n===\n\nSub\nline two\n---')).toEqual(['1:Title@0', '2:Sub line two@3']);
    expect(brief('- item\n---\n\n> quote\n---\n\n---\n\n***\n---')).toEqual([]);
    expect(brief('| a | b |\n| --- | --- |')).toEqual([]);
  });

  it('skips frontmatter only when it is closed', () => {
    expect(brief('---\n# not: heading\n---\n# Real')).toEqual(['1:Real@3']);
    expect(brief('---\n# Real')).toEqual(['1:Real@1']);
  });

  it('skips fenced code, also inside lists and with longer fences', () => {
    expect(brief('```sh\n# comment\n```\n# A')).toEqual(['1:A@3']);
    expect(brief('````md\n```\n# no\n```\n````\n# A')).toEqual(['1:A@5']);
    expect(brief('~~~\n# no\n```\n~~~\n# A')).toEqual(['1:A@4']);
    expect(brief('- ```sh\n  # no\n  ```\n# A')).toEqual(['1:A@3']);
    expect(brief('```inline``` text\n# A')).toEqual(['1:A@1']);
    expect(brief('# A\n```\n# no')).toEqual(['1:A@0']);
  });

  it('skips math, comments and HTML blocks', () => {
    expect(brief('$$\n# no\n$$\n# A')).toEqual(['1:A@3']);
    expect(brief('%%\n# no\n%%\n# A')).toEqual(['1:A@3']);
    expect(brief('<!--\n# no\n-->\n# A')).toEqual(['1:A@3']);
    expect(brief('<div>\n# no\n</div>\n\n# A')).toEqual(['1:A@4']);
    expect(brief('<pre>\n\n# no\n</pre>\n# A')).toEqual(['1:A@4']);
    // A stray opener must not swallow the rest of the note.
    expect(brief('$$ price\n# A')).toEqual(['1:A@1']);
    expect(brief('%% note\n# A')).toEqual(['1:A@1']);
  });

  it('caches by document', () => {
    const doc = Text.of(['# A', 'b']);
    expect(headingsOf(doc)).toBe(headingsOf(doc));
    expect(headingsOf(doc)).toHaveLength(1);
  });
});

describe('sections', () => {
  const h = parse('# A\n\n## B\ntext\n### C\n\n## D\n# E\nlast');
  it('ends a section before the next heading of the same or a higher level', () => {
    expect(h.map((_, i) => sectionEndLine(h, i, 9))).toEqual([6, 5, 5, 6, 8]);
  });
  it('finds the heading a line belongs to', () => {
    expect(headingAtLine(h, 0)).toBe(0);
    expect(headingAtLine(h, 3)).toBe(1);
    expect(headingAtLine(h, 8)).toBe(4);
    expect(headingAtLine([], 3)).toBe(-1);
  });
});

describe('plainText', () => {
  it('removes inline markup', () => {
    expect(plainText('**Bold** *it* ~~x~~ ==hl== `co*de*`')).toBe('Bold it x hl co*de*');
    expect(plainText('***both*** and snake_case_name _em_')).toBe('both and snake_case_name em');
    expect(plainText('[text](https://a.b/c_(d)) [[Note|alias]] [[Note#Part]] ![[pic.png]]')).toBe('text alias Note > Part pic.png');
    expect(plainText('a<br>b \\*c\\* %%hidden%% [^1] ^block-id')).toBe('ab *c*');
  });
});

describe('findHeading', () => {
  const h = parse('# Setup\n## Install: macOS\n## Usage\n# 部署 说明\n## Usage\n## **Bold** title');
  it('matches Obsidian heading links', () => {
    expect(findHeading(h, 'setup')).toBe(0);
    expect(findHeading(h, '#Install macOS')).toBe(1);
    expect(findHeading(h, '部署 说明#Usage')).toBe(4);
    expect(findHeading(h, 'Bold title')).toBe(5);
  });
  it('matches GitHub anchors', () => {
    expect(slugify('Install: macOS')).toBe('install-macos');
    expect(findHeading(h, '#install-macos')).toBe(1);
    expect(findHeading(h, '#usage-1')).toBe(4);
    expect(findHeading(h, encodeURIComponent('部署-说明'))).toBe(3);
    expect(findHeading(h, 'missing')).toBe(-1);
  });
});
