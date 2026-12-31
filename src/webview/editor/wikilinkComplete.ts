// `[[` autocompletion like Obsidian's: notes and attachments, and after `#` the
// headings of the note (`[[#` lists those of this note).
import { autocompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import type { Extension } from '@codemirror/state';
import type { LinkResolver } from '../links';
import { headingsOf, parseHeadings, type Heading } from '../markdown/headings';

/** Insert `text` and make sure that the link is closed, with the cursor behind it. */
const insertTarget =
  (text: string): Completion['apply'] =>
  (view, _completion, from, to) => {
    const closed = view.state.doc.sliceString(to, to + 2) === ']]';
    view.dispatch({
      changes: { from, to, insert: text + (closed ? '' : ']]') },
      selection: { anchor: from + text.length + 2 },
      userEvent: 'input.complete',
    });
  };

/** Characters that mean something in a link are left out of a heading, as in Obsidian. */
export function headingLinkText(heading: Heading): string {
  return heading.text
    .replace(/[#|^\[\]\\]|%%|:(?=:)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function wikilinkCompletion(getResolver: () => LinkResolver | null, readFile: (target: string) => Promise<string | null>): Extension {
  const headings = async (ctx: CompletionContext, note: string, from: number): Promise<CompletionResult | null> => {
    let found: readonly Heading[];
    if (note.trim()) {
      const text = await readFile(note.trim());
      if (text === null || ctx.aborted) return null;
      found = parseHeadings(text.split(/\r?\n/));
    } else found = headingsOf(ctx.state.doc);
    const options = found
      .map((h, i): Completion => ({
        label: headingLinkText(h),
        detail: `H${h.level}`,
        apply: insertTarget(headingLinkText(h)),
        boost: -i / 1000, // equally good matches stay in the order of the note
      }))
      .filter((o) => o.label);
    return { from, options, validFor: /^[^[\]|#]*$/ };
  };

  const source = (ctx: CompletionContext): CompletionResult | null | Promise<CompletionResult | null> => {
    const resolver = getResolver();
    if (!resolver) return null;
    const line = ctx.state.doc.lineAt(ctx.pos);
    const m = /!?\[\[([^[\]|]*)$/.exec(line.text.slice(0, ctx.pos - line.from));
    if (!m) return null;
    const hash = m[1].lastIndexOf('#');
    if (hash >= 0) {
      const part = m[1].slice(hash + 1);
      return part.startsWith('^') ? null : headings(ctx, m[1].slice(0, m[1].indexOf('#')), ctx.pos - part.length);
    }
    const options = resolver.completionItems().map((it): Completion => ({
      label: it.label,
      detail: it.isNote ? '' : it.detail,
      type: it.isNote ? 'text' : 'variable',
      apply: insertTarget(it.label),
    }));
    return { from: ctx.pos - m[1].length, options, validFor: /^[^[\]|#]*$/ };
  };
  return autocompletion({ override: [source], icons: false, activateOnTyping: true, maxRenderedOptions: 50 });
}
