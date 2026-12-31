// Converts pasted rich text (web pages, office documents, chats) to Markdown, like
// Obsidian's "Auto convert HTML". The HTML is only parsed, never inserted into a page,
// so nothing in it is executed or loaded.

/** Elements whose content is never text of the note. */
const SKIP = /^(?:script|style|meta|link|title|head|noscript|template|svg|button|select|textarea|object|iframe)$/;
const BLOCK =
  /^(?:address|article|aside|blockquote|body|center|dd|details|dialog|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hgroup|hr|li|main|menu|nav|ol|p|pre|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)$/;
/** Without any of these the plain text of the clipboard is just as good. */
const RICH = 'h1,h2,h3,h4,h5,h6,a[href],strong,b,em,i,del,s,strike,mark,code,pre,ul,ol,table,blockquote,img[src],hr,.katex';

interface Context {
  /** Marks already open around the current text. */
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  /** No line breaks: headings and table cells. */
  oneLine?: boolean;
  /** Indentation of nested list content. */
  indent: string;
}

/** Markdown for a piece of HTML, or null when it has no formatting worth converting. */
export function htmlToMarkdown(html: string, indent = '    '): string | null {
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  if (!body.querySelector(RICH) && !styledText(body)) return null;
  const text = flow(body, { indent }).join('\n\n').replace(/[ \t]+$/gm, '').trim();
  return text || null;
}

/** Office documents mark bold and italic text with styles only. */
function styledText(root: Element): boolean {
  return [...root.querySelectorAll('span[style]')].some((el) => {
    const s = marksOf(el as HTMLElement);
    return s.bold || s.italic || s.strike;
  });
}

const tag = (el: Element) => el.tagName.toLowerCase();
const isElement = (n: Node): n is HTMLElement => n.nodeType === 1;

// ---- blocks ---------------------------------------------------------------------------

/** The blocks in an element: text between block elements becomes a paragraph. */
function flow(parent: Element, ctx: Context): string[] {
  const out: string[] = [];
  let run: Node[] = [];
  const flush = () => {
    const text = tidy(run.map((n) => inline(n, ctx)).join(''));
    if (text) out.push(escapeStart(text));
    run = [];
  };
  for (const node of parent.childNodes) {
    if (isElement(node) && (BLOCK.test(tag(node)) || containsBlock(node))) {
      flush();
      out.push(...block(node, ctx));
    } else run.push(node);
  }
  flush();
  return out;
}

/** An inline element around blocks, such as the `<b>` around everything from Google Docs. */
function containsBlock(el: HTMLElement): boolean {
  return !SKIP.test(tag(el)) && [...el.querySelectorAll('*')].some((n) => BLOCK.test(tag(n)));
}

function block(el: HTMLElement, ctx: Context): string[] {
  const name = tag(el);
  if (SKIP.test(name)) return [];
  const heading = /^h([1-6])$/.exec(name);
  if (heading) {
    const text = tidy(children(el, { ...ctx, bold: true, oneLine: true }));
    return text ? [`${'#'.repeat(Number(heading[1]))} ${text}`] : [];
  }
  switch (name) {
    case 'hr':
      return ['---'];
    case 'pre':
      return [codeBlock(el)];
    case 'ul':
    case 'ol':
    case 'menu':
      return list(el, name === 'ol', ctx);
    case 'blockquote': {
      const text = flow(el, ctx).join('\n\n');
      return text ? [text.replace(/^/gm, '> ').replace(/^> $/gm, '>')] : [];
    }
    case 'table':
      return table(el as HTMLTableElement, ctx);
    default:
      return flow(el, ctx);
  }
}

function codeBlock(el: HTMLElement): string {
  const code = el.querySelector('code') ?? el;
  const hint = [code, el, el.parentElement].map((n) => /\b(?:language|lang|highlight-source|brush:)-?\s*([\w+#-]+)/.exec(n?.className ?? '')?.[1]).find(Boolean) ?? '';
  const copy = code.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  const text = (copy.textContent ?? '').replace(/\u00a0/g, ' ').replace(/^\n+|\s+$/g, '');
  const fence = '`'.repeat(Math.max(3, ...(text.match(/`{3,}/g) ?? []).map((m) => m.length + 1)));
  return `${fence}${hint}\n${text}\n${fence}`;
}

function list(el: HTMLElement, ordered: boolean, ctx: Context): string[] {
  let n = Number(el.getAttribute('start') ?? 1) || 1;
  const items: string[] = [];
  for (const li of el.children) {
    // Some editors put nested lists beside their item instead of into it.
    if (/^(?:ul|ol|menu)$/.test(tag(li))) {
      const nested = list(li as HTMLElement, tag(li) === 'ol', ctx).join('\n');
      if (nested) items.push(indentLines(nested, ctx.indent));
      continue;
    }
    const box = li.querySelector<HTMLInputElement>(':scope > input[type="checkbox"], :scope > :not(ul, ol) input[type="checkbox"]');
    const task = box ? `[${box.checked || box.hasAttribute('checked') ? 'x' : ' '}] ` : '';
    const parts = flow(li, ctx);
    let text = '';
    parts.forEach((part, i) => {
      if (!i) text = isListText(part) ? `\n${indentLines(part, ctx.indent)}` : indentLines(part, ctx.indent).trimStart();
      else text += (isListText(part) ? '\n' : '\n\n') + indentLines(part, ctx.indent);
    });
    if (!text && !task) continue;
    items.push(`${ordered ? `${n++}.` : '-'} ${task}${text}`);
  }
  return items.length ? [items.join('\n')] : [];
}

const isListText = (text: string) => /^(?:[-*+]|\d+[.)]) /.test(text);
const indentLines = (text: string, indent: string) => text.replace(/^(?=.)/gm, indent);

function table(el: HTMLTableElement, ctx: Context): string[] {
  const rows = [...el.querySelectorAll('tr')].filter((tr) => tr.closest('table') === el);
  const cells = rows.map((tr) => [...tr.children].filter((c): c is HTMLTableCellElement => /^t[dh]$/.test(tag(c))));
  const width = Math.max(0, ...cells.map((r) => r.length));
  // Tables made for layout: one column, or tables and lists in the cells.
  if (width < 2 || el.querySelector('table, ul, ol, pre, h1, h2, h3')) return cells.flat().flatMap((c) => flow(c, ctx));
  const text = (c: HTMLTableCellElement | undefined, header: boolean) =>
    c
      ? tidy(flow(c, { ...ctx, bold: header || ctx.bold }).join('\n'))
          .replace(/\|/g, '\\|')
          .replace(/\n+/g, '<br>')
      : '';
  const line = (values: string[]) => `| ${values.join(' | ')} |`;
  const aligns = Array.from({ length: width }, (_, c) => {
    const cell = cells.map((r) => r[c]).find((x) => x && (x.align || x.style.textAlign));
    const align = cell?.style.textAlign || cell?.align;
    return align === 'center' ? ':---:' : align === 'right' || align === 'end' ? '---:' : '---';
  });
  const body = cells.map((r, i) => line(Array.from({ length: width }, (_, c) => text(r[c], i === 0))));
  return [[body[0], line(aligns), ...body.slice(1)].join('\n')];
}

// ---- text ------------------------------------------------------------------------------

function children(el: Node, ctx: Context): string {
  return [...el.childNodes].map((n) => inline(n, ctx)).join('');
}

/** Bold, italic and struck-through text by tag or by style; styles also switch them off. */
function marksOf(el: HTMLElement): { bold: boolean; italic: boolean; strike: boolean } {
  const name = tag(el);
  const { fontWeight, fontStyle, textDecoration, textDecorationLine } = el.style;
  const weight = fontWeight === 'bold' ? 700 : fontWeight === 'normal' ? 400 : Number(fontWeight);
  return {
    bold: weight ? weight >= 600 : /^(?:b|strong)$/.test(name),
    italic: fontStyle ? /italic|oblique/.test(fontStyle) : /^(?:i|em|cite|dfn|var)$/.test(name),
    strike: /^(?:s|del|strike)$/.test(name) || /line-through/.test(`${textDecoration} ${textDecorationLine}`),
  };
}

function inline(node: Node, ctx: Context): string {
  if (node.nodeType === 3) return escapeText((node.nodeValue ?? '').replace(/[\s\u00a0]+/g, ' '));
  if (!isElement(node)) return '';
  const name = tag(node);
  if (SKIP.test(name) || node.getAttribute('aria-hidden') === 'true') return '';
  if (node.matches('.katex, .katex-display, math')) return math(node);
  switch (name) {
    case 'br':
      return ctx.oneLine ? ' ' : '\n';
    case 'code':
    case 'samp':
    case 'tt':
      return inlineCode(node.textContent ?? '');
    case 'kbd':
    case 'sub':
    case 'sup': {
      const text = children(node, ctx);
      return text.trim() ? `<${name}>${text}</${name}>` : '';
    }
    case 'mark':
      return wrap(children(node, ctx), '==');
    case 'img':
      return image(node as HTMLImageElement);
    case 'a':
      return link(node as HTMLAnchorElement, ctx);
    case 'input':
      return '';
  }
  const marks = marksOf(node);
  const bold = marks.bold && !ctx.bold;
  const italic = marks.italic && !ctx.italic;
  const strike = marks.strike && !ctx.strike;
  let text = children(node, { ...ctx, bold: ctx.bold || bold, italic: ctx.italic || italic, strike: ctx.strike || strike });
  if (strike) text = wrap(text, '~~');
  if (italic) text = wrap(text, '*');
  if (bold) text = wrap(text, '**');
  return text;
}

/** Put marks around the text itself: they do not work next to a space inside them. */
function wrap(text: string, mark: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
  if (!m[2]) return text;
  // One pair of marks cannot span paragraphs or lines of a list.
  return m[1] + m[2].split('\n').map((l) => (l.trim() ? `${mark}${l.trim()}${mark}` : l)).join('\n') + m[3];
}

function inlineCode(raw: string): string {
  const text = raw.replace(/[\s\u00a0]+/g, ' ');
  if (!text.trim()) return text;
  const fence = '`'.repeat(Math.max(0, ...(text.match(/`+/g) ?? []).map((m) => m.length)) + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

const address = (url: string) => (/[\s()<>]/.test(url) ? `<${url.replace(/[<>]/g, encodeURIComponent)}>` : url);

function image(img: HTMLImageElement): string {
  const src = img.getAttribute('src') ?? '';
  const alt = (img.getAttribute('alt') ?? '').replace(/[\s[\]]+/g, ' ').trim();
  if (!src || /^(?:data|blob|file):/i.test(src)) return alt;
  return `![${alt}](${address(src)})`;
}

function link(a: HTMLAnchorElement, ctx: Context): string {
  const href = a.getAttribute('href') ?? '';
  const text = children(a, { ...ctx, oneLine: true });
  const label = text.trim();
  if (!label || !href || /^(?:javascript|data|about|blob):/i.test(href) || href.startsWith('#')) return text;
  if (label.replace(/\\/g, '') === href) return text.replace(label, /[()\s<>]/.test(href) ? `<${href}>` : href);
  return text.replace(label, () => `[${label}](${address(href)})`);
}

/** Formulas drawn by KaTeX, or MathML that carries its TeX source. */
function math(el: HTMLElement): string {
  const tex = el.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
  if (!tex) return escapeText(el.textContent ?? '');
  const display = el.matches('.katex-display') || !!el.closest('.katex-display') || el.getAttribute('display') === 'block';
  return display ? `\n$$\n${tex}\n$$\n` : `$${tex}$`;
}

/** Escape what would otherwise be read as Markdown. */
function escapeText(text: string): string {
  return text
    .replace(/[*`]/g, '\\$&')
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_')
    .replace(/\[(?=[^\]]*\](?:\(|\[))|\[(?=\[)/g, '\\[')
    .replace(/<(?=[a-z/!?])/gi, '\\<');
}

const escapeStart = (text: string) => text.replace(/^(?:(#{1,6}|[-+]|>)(?=\s|$)|(\d+)([.)])(?=\s))/gm, (_, mark: string | undefined, n: string, dot: string) => (mark ? `\\${mark}` : `${n}\\${dot}`));

/** One space between words, none around line breaks. */
const tidy = (text: string) => text.replace(/ {2,}/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
