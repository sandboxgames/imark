// Heading scanner used by the outline, folding and heading links. It works on the
// plain lines of the note (not on the editor's syntax tree, which is only complete
// for the part of a long note that has been parsed so far) and skips everything a
// `#` line does not mean a heading in: frontmatter, code, math, comments, HTML.
import type { Text } from '@codemirror/state';

export interface Heading {
  /** 1–6 */
  level: number;
  /** Display text without inline Markdown markup. */
  text: string;
  /** Heading text as written. */
  raw: string;
  /** Zero-based first line. */
  line: number;
  /** Zero-based last line (differs from `line` for setext headings). */
  endLine: number;
  /** Offset of the start of `line`. */
  from: number;
  /** Offset of the end of `endLine`. */
  to: number;
}

/** Any other line is just text. */
const MARKED = /^\s*(?:[-#`~=*+_>$%<]|\d{1,9}[.)])/;
const INDENTED = /^(?: {4}|\t)/;
const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
// A fence may open right after list markers (`- ```sh`).
const FENCE = /^(?: {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]+)* {0,3}(`{3,}|~{3,})(.*)$/;
const BLOCK_START = /^ {0,3}(?:>|[-*+](?:[ \t]|$)|\d{1,9}[.)](?:[ \t]|$)|(?:(?:\*[ \t]*){3,}|(?:_[ \t]*){3,}|(?:-[ \t]*){3,})$)/;
const RAW_HTML = /^ {0,3}<(script|pre|style|textarea)(?=[\s>]|$)/i;
const HTML_BLOCK =
  /^ {0,3}<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?=[\s/>]|$)/i;

export function parseHeadings(lines: readonly string[]): Heading[] {
  const out: Heading[] = [];
  const offsets = new Array<number>(lines.length + 1);
  offsets[0] = 0;
  for (let i = 0; i < lines.length; i++) offsets[i + 1] = offsets[i] + lines[i].length + 1;

  /** Index of the first line at or after `start` that matches, or -1. */
  const find = (start: number, test: (line: string) => boolean) => {
    for (let i = start; i < lines.length; i++) if (test(lines[i])) return i;
    return -1;
  };
  const push = (level: number, raw: string, line: number, endLine: number) => {
    out.push({ level, raw, text: headingText(raw), line, endLine, from: offsets[line], to: offsets[endLine] + lines[endLine].length });
  };

  let i = 0;
  if (lines[0] === '---') {
    const end = find(1, (l) => l === '---' || l === '...');
    if (end > 0) i = end + 1;
  }
  let para = -1; // first line of the current paragraph
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (!/\S/.test(line)) {
      para = -1;
      continue;
    }
    if (!MARKED.test(line)) {
      if (para < 0 && !INDENTED.test(line)) para = i;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence && !(fence[1][0] === '`' && fence[2].includes('`'))) {
      const close = new RegExp(`^\\s*(?:>\\s?)*\\s*${fence[1][0] === '`' ? '`' : '~'}{${fence[1].length},}[ \\t]*$`);
      const end = find(i + 1, (l) => close.test(l));
      i = end < 0 ? lines.length : end;
      para = -1;
      continue;
    }
    const atx = ATX.exec(line);
    if (atx) {
      push(atx[1].length, (atx[2] ?? '').replace(/(?:^|[ \t]+)#+[ \t]*$/, '').trim(), i, i);
      para = -1;
      continue;
    }
    if (para >= 0) {
      const setext = SETEXT.exec(line);
      if (setext) {
        const raw = lines
          .slice(para, i)
          .map((l) => l.trim())
          .join(' ');
        push(setext[1][0] === '=' ? 1 : 2, raw, para, i);
        para = -1;
        continue;
      }
    }
    const trimmed = line.trimStart();
    if (trimmed.startsWith('$$') && !trimmed.slice(2).includes('$$')) {
      const end = find(i + 1, (l) => l.includes('$$'));
      if (end >= 0) i = end;
      para = -1;
      continue;
    }
    if (trimmed.startsWith('%%') && !trimmed.slice(2).includes('%%')) {
      const end = find(i + 1, (l) => l.includes('%%'));
      if (end >= 0) i = end;
      para = -1;
      continue;
    }
    if (trimmed.startsWith('<!--')) {
      if (!trimmed.slice(4).includes('-->')) {
        const end = find(i + 1, (l) => l.includes('-->'));
        i = end < 0 ? lines.length : end;
      }
      para = -1;
      continue;
    }
    const rawHtml = RAW_HTML.exec(line);
    if (rawHtml) {
      const close = new RegExp(`</${rawHtml[1]}>`, 'i');
      if (!close.test(line)) {
        const end = find(i + 1, (l) => close.test(l));
        i = end < 0 ? lines.length : end;
      }
      para = -1;
      continue;
    }
    if (HTML_BLOCK.test(line)) {
      const end = find(i + 1, (l) => !l.trim());
      i = end < 0 ? lines.length : end;
      para = -1;
      continue;
    }
    if (BLOCK_START.test(line)) para = -1;
    else if (para < 0 && !INDENTED.test(line)) para = i;
  }
  return out;
}

const cache = new WeakMap<Text, Heading[]>();

/** Headings of an editor document (cached: `Text` values are immutable). */
export function headingsOf(doc: Text): Heading[] {
  let h = cache.get(doc);
  if (!h) {
    h = parseHeadings(doc.toJSON());
    cache.set(doc, h);
  }
  return h;
}

/** Last heading whose first line is at or before `line` (zero-based), or -1. */
export function headingAtLine(headings: readonly Heading[], line: number): number {
  let lo = 0;
  let hi = headings.length - 1;
  let hit = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (headings[mid].line <= line) {
      hit = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return hit;
}

/** Zero-based last line of the section that starts at `headings[index]`, including subsections. */
export function sectionEndLine(headings: readonly Heading[], index: number, lineCount: number): number {
  const { level } = headings[index];
  for (let i = index + 1; i < headings.length; i++) if (headings[i].level <= level) return headings[i].line - 1;
  return lineCount - 1;
}

// ---- text helpers ---------------------------------------------------------------------------

/** The headings are read again after every key, but hardly any of them has changed. */
const texts = new Map<string, string>();

function headingText(raw: string): string {
  let text = texts.get(raw);
  if (text === undefined) {
    if (texts.size > 5000) texts.clear();
    text = plainText(raw);
    texts.set(raw, text);
  }
  return text;
}

/** Strip inline Markdown from heading text for display and comparison. */
export function plainText(src: string): string {
  const codes: string[] = [];
  let s = src
    .replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_m, _t, code: string) => {
      codes.push(code.trim());
      return `\u0000${codes.length - 1}\u0000`;
    })
    .replace(/%%[\s\S]*?%%/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/!?\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g, (_m, target: string, alias?: string) => (alias ? alias : target.replace(/^#/, '').replace(/#/g, ' > ')))
    .replace(/!?\[([^\]]*)\]\([^()]*(?:\([^()]*\)[^()]*)*\)/g, '$1')
    .replace(/!?\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/\[\^[^\]]+\]/g, '')
    .replace(/<(https?:\/\/[^>\s]+|[^>\s@]+@[^>\s]+)>/g, '$1')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/(?<!\\)(\*\*\*|\*\*|\*)(?=\S)([\s\S]*?\S)\1/g, '$2')
    .replace(/(?<!\\)(\*\*|\*)(?=\S)([\s\S]*?\S)\1/g, '$2')
    .replace(/(?<![\\\p{L}\p{N}_])(___|__|_)(?=\S)([\s\S]*?\S)\1(?![\p{L}\p{N}_])/gu, '$2')
    .replace(/(?<!\\)(~~|==)(?=\S)([\s\S]*?\S)\1/g, '$2')
    .replace(/[ \t]+\^[A-Za-z0-9-]+$/, '')
    .replace(/\\([!-/:-@[-`{-~])/g, '$1');
  s = s.replace(/\u0000(\d+)\u0000/g, (_m, n: string) => codes[Number(n)]);
  return s.replace(/\s+/g, ' ').trim();
}

/** Comparison key that ignores the characters Obsidian drops from heading links. */
function linkKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[#|^:%[\]\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** GitHub-style anchor of a heading (`[text](#anchor)`). */
export function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replace(/ /g, '-');
}

/**
 * Find the heading a link points to: Obsidian style (`Heading`, `Parent#Child`)
 * or a GitHub-style anchor (`my-heading`, `my-heading-1`). Returns an index or -1.
 */
export function findHeading(headings: readonly Heading[], target: string): number {
  let wanted = target.replace(/^#+/, '');
  try {
    wanted = decodeURIComponent(wanted);
  } catch {
    /* keep as written */
  }
  const path = wanted.split('#').map(linkKey).filter(Boolean);
  if (path.length) {
    let from = 0;
    let level = 0;
    let hit = -1;
    for (const part of path) {
      hit = -1;
      for (let i = from; i < headings.length; i++) {
        if (level && headings[i].level <= level) break;
        if (linkKey(headings[i].text) === part || linkKey(headings[i].raw) === part) {
          hit = i;
          break;
        }
      }
      if (hit < 0) break;
      from = hit + 1;
      level = headings[hit].level;
    }
    if (hit >= 0) return hit;
  }
  const seen = new Map<string, number>();
  const slug = wanted.toLowerCase();
  for (let i = 0; i < headings.length; i++) {
    const base = slugify(headings[i].text);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    if ((n ? `${base}-${n}` : base) === slug) return i;
  }
  return -1;
}
