// Paste and drop. Images: send the bytes to the extension host, which stores them in
// the attachments folder, then insert a link at the cursor. Rich text becomes
// Markdown, and an address pasted over selected text makes a link of it.
import { indentUnit, syntaxTree } from '@codemirror/language';
import type { EditorState, Extension } from '@codemirror/state';
import { EditorView, type Command } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import type { AttachmentSavedMessage, LinkStyle } from '../../shared/protocol';
import { host } from '../host';
import { t } from '../i18n';
import { encodePath } from '../links';
import { htmlToMarkdown } from '../markdown/htmlToMarkdown';
import { editorConfigFacet } from './livePreview';

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function linkFor(msg: AttachmentSavedMessage, style: LinkStyle): string {
  if (style === 'wikilink') return `![[${msg.name}]]`;
  return `![](${encodePath(msg.relPath)})`;
}

async function insertFiles(view: EditorView, files: File[], style: () => LinkStyle, pos: number): Promise<void> {
  const images = files.filter((f) => /^image\//.test(f.type) || /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(f.name));
  if (!images.length) return;
  const placeholder = `![${images.length > 1 ? t('image.savingMany', { n: images.length }) : t('image.saving')}]()`;
  view.dispatch({ changes: { from: pos, insert: placeholder } });
  const links: string[] = [];
  for (const file of images) {
    try {
      const data = await fileToBase64(file);
      const reply = await host.request<AttachmentSavedMessage>((id) => ({
        type: 'saveAttachment',
        id,
        name: file.name,
        mime: file.type,
        data,
      }));
      if (reply.error) {
        host.post({ type: 'notify', level: 'error', message: t('image.saveFailed', { error: reply.error }) });
        continue;
      }
      links.push(linkFor(reply, style()));
    } catch (e) {
      host.post({ type: 'notify', level: 'error', message: t('image.saveFailed', { error: String(e) }) });
    }
  }
  // Replace the placeholder wherever it ended up.
  const text = view.state.doc.toString();
  const idx = text.indexOf(placeholder);
  const insert = links.join('\n');
  if (idx >= 0) {
    view.dispatch({ changes: { from: idx, to: idx + placeholder.length, insert }, selection: { anchor: idx + insert.length } });
  } else {
    const at = view.state.selection.main.head;
    view.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length } });
  }
}

const ADDRESS = /^(?:https?:\/\/|mailto:)[^\s<>]+$/i;
const LITERAL = /^(?:FencedCode|CodeBlock|InlineCode|BlockMath|InlineMath|Frontmatter)$/;

/** Code, formulas and properties take pasted text as it is. */
function isLiteral(state: EditorState, pos: number): boolean {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1); n; n = n.parent) if (LITERAL.test(n.name)) return true;
  return false;
}

/** Text of the clipboard as Markdown, or null when its plain text should be used. */
function richText(data: DataTransfer, indent: string): string | null {
  const html = data.getData('text/html');
  // Code copied in VS Code carries colours, not formatting.
  if (!html || data.types.includes('vscode-editor-data')) return null;
  return htmlToMarkdown(html, indent);
}

function insertMarkdown(view: EditorView, text: string) {
  const { state } = view;
  const { from, to } = state.selection.main;
  const before = state.sliceDoc(state.doc.lineAt(from).from, from);
  const after = state.sliceDoc(to, state.doc.lineAt(to).to);
  // Blocks cannot start or end in the middle of a line.
  const isBlock = /\n/.test(text) || /^(?:#{1,6} |> |[-*+] |\d+[.)] |```|\| |\$\$|---$)/.test(text);
  const lead = isBlock && before.replace(/^\s*(?:>\s?|[-*+]\s|\d+[.)]\s|\[.\]\s)*/, '') ? '\n\n' : '';
  const trail = isBlock && after.trim() ? '\n\n' : '';
  view.dispatch({ ...state.replaceSelection(lead + text + trail), userEvent: 'input.paste', scrollIntoView: true });
}

/** Paste without any conversion (Mod-Shift-V). */
export const pastePlain: Command = (view) => {
  void navigator.clipboard.readText().then(
    (text) => view.dispatch({ ...view.state.replaceSelection(view.state.toText(text)), userEvent: 'input.paste', scrollIntoView: true }),
    () => undefined,
  );
  return true;
};

export function pasteAndDrop(): Extension {
  const style = (view: EditorView) => () => view.state.facet(editorConfigFacet)?.attachmentLinkStyle ?? 'markdown';
  return EditorView.domEventHandlers({
    paste(event, view) {
      const data = event.clipboardData;
      if (!data) return false;
      const { state } = view;
      const { main, ranges } = state.selection;
      const plain = data.getData('text/plain');
      const literal = isLiteral(state, main.from);
      const rich = literal ? null : richText(data, state.facet(indentUnit));

      // Office programs add a picture of the copied text; the text itself is wanted.
      const files = Array.from(data.files);
      const wantsText = !!plain && (literal || (rich !== null && !/^!\[[^\]]*\]\([^)]*\)$/.test(rich)));
      if (files.length && !wantsText && (!plain || files.some((f) => f.type.startsWith('image/')))) {
        event.preventDefault();
        void insertFiles(view, files, style(view), main.head);
        return true;
      }

      // An address pasted over text turns the text into a link.
      const url = plain.trim();
      if (ranges.length === 1 && !main.empty && !literal && ADDRESS.test(url)) {
        const text = state.sliceDoc(main.from, main.to);
        if (!text.includes('\n') && !ADDRESS.test(text.trim())) {
          event.preventDefault();
          const insert = `[${text}](${/[()]/.test(url) ? `<${url}>` : url})`;
          view.dispatch({ changes: { from: main.from, to: main.to, insert }, selection: { anchor: main.from + insert.length }, userEvent: 'input.paste' });
          return true;
        }
      }

      if (rich === null || ranges.length > 1 || state.facet(editorConfigFacet)?.convertPastedHtml === false) return false;
      event.preventDefault();
      insertMarkdown(view, rich);
      return true;
    },
    drop(event, view) {
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (!files.length) return false;
      event.preventDefault();
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.head;
      void insertFiles(view, files, style(view), pos);
      return true;
    },
  });
}
