// Right-click menu of the editor: link, clipboard, formatting, paragraph type,
// insertions and folding, like Obsidian's.
import { selectAll } from '@codemirror/commands';
import type { Extension, StateCommand } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import { EditorView, ViewPlugin, type Command } from '@codemirror/view';
import { host } from '../host';
import { t, type MessageKey } from '../i18n';
import { openMenu, shortcutLabel, type MenuEntry } from '../ui/menu';
import { openImagePreview } from '../ui/previewModal';
import {
  clearFormatting,
  insertCallout,
  insertCodeBlock,
  insertDiagram,
  insertFootnote,
  insertHorizontalRule,
  insertLink,
  insertMathBlock,
  insertWikilink,
  linkAtCursor,
  setHeading,
  toggleBlockquote,
  toggleBold,
  toggleBulletList,
  toggleComment,
  toggleHighlight,
  toggleInlineCode,
  toggleInlineMath,
  toggleItalic,
  toggleOrderedList,
  toggleStrikethrough,
  toggleTaskList,
  type LinkAtCursor,
} from './commands';
import { insertTable } from './tableNav';
import { foldRangeAround, isFolded, toggleFoldAtCursor } from './folding';

const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** On macOS Ctrl-click is a right click. */
export function isContextClick(e: MouseEvent): boolean {
  return e.button === 2 || (MAC && e.button === 0 && e.ctrlKey);
}

/** A rendered block or image, as opposed to text. */
const WIDGETS = '.cm-embed-block, .internal-embed, .image-embed, .audio-embed, .video-embed, .pdf-embed';

export function editorContextMenu(openLink: (kind: LinkAtCursor['kind'], target: string) => void): Extension {
  return [
    EditorView.domEventHandlers({
      mousedown(e, view) {
        if (!isContextClick(e)) return false;
        // Keep Chromium from selecting the word under the pointer.
        e.preventDefault();
        if ((e.target as Element).closest(WIDGETS)) return true;
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }, false);
        if (!view.state.selection.ranges.some((r) => r.from <= pos && pos <= r.to)) view.dispatch({ selection: { anchor: pos } });
        view.focus();
        return true;
      },
    }),
    // Widgets keep their events from the editor, so this listens above them.
    ViewPlugin.define((view) => {
      const open = (e: MouseEvent) => {
        if (e.defaultPrevented) return; // tables and diagrams have menus of their own
        e.preventDefault();
        const widget = (e.target as Element).closest<HTMLElement>(WIDGETS);
        const byKeyboard = !e.clientX && !e.clientY;
        openMenu(widget ? widgetEntries(view, widget) : entries(view, openLink), byKeyboard ? caretPlace(view) : { x: e.clientX, y: e.clientY });
      };
      view.scrollDOM.addEventListener('contextmenu', open);
      return { destroy: () => view.scrollDOM.removeEventListener('contextmenu', open) };
    }),
  ];
}

/** Menu of an image or a rendered block. */
function widgetEntries(view: EditorView, widget: HTMLElement): MenuEntry[] {
  const from = view.posAtDOM(widget);
  let node = syntaxTree(view.state).resolveInner(from, 1);
  while (node.parent && node.parent.from === from && node.parent.name !== 'Document') node = node.parent;
  const to = widget.matches('.cm-embed-block') ? view.lineBlockAt(from).to : node.to;
  const img = widget.querySelector<HTMLImageElement>(':scope > img');
  return [
    ...(img ? [{ icon: 'maximize', label: t('block.zoomImage'), action: () => openImagePreview(img.src, img.alt) }] : []),
    {
      icon: 'code',
      label: t('diagram.edit'),
      action: () => {
        view.dispatch({ selection: { anchor: from } });
        view.focus();
      },
    },
    { icon: 'copy', label: t('block.copySource'), action: () => void navigator.clipboard?.writeText(view.state.sliceDoc(from, to)) },
  ];
}

function caretPlace(view: EditorView): { x: number; y: number } {
  const r = view.coordsAtPos(view.state.selection.main.head) ?? view.dom.getBoundingClientRect();
  return { x: r.left, y: r.bottom + 4 };
}

function entries(view: EditorView, openLink: (kind: LinkAtCursor['kind'], target: string) => void): MenuEntry[] {
  const { state } = view;
  const run = (command: Command | StateCommand) => () => {
    view.focus(); // first: a new table takes the focus
    (command as Command)(view);
  };
  const item = (icon: string, label: MessageKey, command: Command | StateCommand, key?: string): MenuEntry => ({
    icon,
    label: t(label),
    shortcut: key && shortcutLabel(key),
    action: run(command),
  });
  const empty = state.selection.ranges.every((r) => r.empty);
  const link = empty ? linkAtCursor(state) : null;
  const fold = foldRangeAround(state, state.selection.main.head);

  return [
    ...(link ? [{ icon: 'link', label: t('edit.openLink'), shortcut: shortcutLabel('Alt-Enter'), action: () => openLink(link.kind, link.target) }, 'sep' as const] : []),
    { icon: 'scissors', label: t('edit.cut'), shortcut: shortcutLabel('Mod-x'), disabled: empty, action: () => clipboardCommand(view, 'cut') },
    { icon: 'copy', label: t('edit.copy'), shortcut: shortcutLabel('Mod-c'), disabled: empty, action: () => clipboardCommand(view, 'copy') },
    { icon: 'clipboard', label: t('edit.paste'), shortcut: shortcutLabel('Mod-v'), action: () => void paste(view) },
    'sep',
    {
      icon: 'bold',
      label: t('edit.format'),
      submenu: [
        item('bold', 'edit.bold', toggleBold, 'Mod-b'),
        item('italic', 'edit.italic', toggleItalic, 'Mod-i'),
        item('strikethrough', 'edit.strikethrough', toggleStrikethrough, 'Mod-Shift-x'),
        item('highlighter', 'edit.highlight', toggleHighlight, 'Mod-Shift-h'),
        'sep',
        item('code', 'edit.code', toggleInlineCode, 'Mod-`'),
        item('sigma', 'edit.math', toggleInlineMath),
        item('percent', 'edit.comment', toggleComment),
        'sep',
        { icon: 'remove-formatting', label: t('edit.clearFormat'), disabled: empty, action: run(clearFormatting) },
      ],
    },
    {
      icon: 'pilcrow',
      label: t('edit.paragraph'),
      submenu: [
        item('list', 'edit.bulletList', toggleBulletList, 'Mod-Alt-u'),
        item('list-ordered', 'edit.numberedList', toggleOrderedList, 'Mod-Alt-o'),
        item('list-checks', 'edit.taskList', toggleTaskList, 'Mod-Alt-x'),
        'sep',
        ...[1, 2, 3, 4, 5, 6].map((n) => ({ icon: `heading-${n}`, label: t('edit.heading', { n }), shortcut: shortcutLabel(`Mod-${n}`), action: run(setHeading(n)) })),
        { icon: 'type', label: t('edit.body'), shortcut: shortcutLabel('Mod-0'), action: run(setHeading(0)) },
        'sep',
        item('quote', 'edit.quote', toggleBlockquote, 'Mod-Alt-q'),
      ],
    },
    {
      icon: 'plus',
      label: t('edit.insert'),
      submenu: [
        item('link', 'edit.link', insertLink, 'Mod-k'),
        item('brackets', 'edit.wikilink', insertWikilink, 'Mod-Shift-k'),
        item('asterisk', 'edit.footnote', insertFootnote),
        'sep',
        item('table', 'edit.table', insertTable, 'Mod-Alt-t'),
        item('square-code', 'edit.codeBlock', insertCodeBlock, 'Mod-Alt-c'),
        item('workflow', 'edit.diagram', insertDiagram),
        item('sigma', 'edit.mathBlock', insertMathBlock, 'Mod-Alt-m'),
        item('info', 'edit.callout', insertCallout, 'Mod-Alt-n'),
        item('minus', 'edit.rule', insertHorizontalRule, 'Mod-Alt--'),
      ],
    },
    'sep',
    ...(fold
      ? [
          {
            icon: isFolded(state, fold) ? 'chevrons-up-down' : 'chevrons-down-up',
            label: t(isFolded(state, fold) ? 'edit.unfold' : 'edit.fold'),
            shortcut: MAC ? '⌥⌘[' : 'Ctrl+Shift+[',
            action: run(toggleFoldAtCursor),
          },
        ]
      : []),
    { icon: 'text-select', label: t('edit.selectAll'), shortcut: shortcutLabel('Mod-a'), action: run(selectAll) },
  ];
}

// ---- clipboard ------------------------------------------------------------------------

function clipboardCommand(view: EditorView, command: 'cut' | 'copy') {
  view.focus();
  document.execCommand(command); // CodeMirror fills in the data
}

/**
 * Paste as if the shortcut had been pressed. VS Code lets its webviews do that
 * directly; elsewhere the clipboard is read and handed to the editor.
 */
async function paste(view: EditorView) {
  view.focus();
  if (document.execCommand('paste')) return;
  const data = new DataTransfer();
  try {
    for (const item of await navigator.clipboard.read()) {
      for (const type of item.types) {
        const blob = await item.getType(type);
        if (type.startsWith('image/')) data.items.add(new File([blob], '', { type }));
        else data.setData(type, await blob.text());
      }
    }
  } catch {
    host.post({ type: 'notify', level: 'info', message: t('edit.pasteFailed', { key: shortcutLabel('Mod-v') }) });
    return;
  }
  view.contentDOM.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
}
