// @vitest-environment jsdom
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { blockWidgetsField } from '../../src/webview/editor/blockWidgets';
import { widgetContext } from '../../src/webview/editor/widgets';
import { LinkResolver } from '../../src/webview/links';
import { obsidianSyntax } from '../../src/webview/markdown/obsidianSyntax';

const NOTE = `---
tags: [a]
---
text

| a | b |
| - | - |
| 1 | 2 |

> [!note] Callout
> text

> plain quote
>
> | c |
> | - |
> | 3 |

- item

  \`\`\`mermaid
  graph LR
  \`\`\`

  - deeper

    $$
    x
    $$

\`\`\`js
const code = '| no | table |';
\`\`\`

<div>html</div>

%%
hidden
%%

end`;

const resolver = new LinkResolver([{ fsPath: '/v', webviewUri: 'https://res/v' }], { fsPath: '/v/a.md', title: 'a', root: 0, path: 'a.md' }, []);
const open = (doc: string, anchor = doc.length) => {
  const state = EditorState.create({ doc, selection: { anchor }, extensions: [markdown({ base: markdownLanguage, extensions: obsidianSyntax }), widgetContext.of({ resolver } as never), blockWidgetsField] });
  ensureSyntaxTree(state, state.doc.length, 1000);
  return state.update({ selection: { anchor } }).state; // the tree is complete now
};
/** First line of everything that is shown as a widget. */
const widgets = (state: EditorState) => {
  const out: string[] = [];
  state.field(blockWidgetsField).decos.between(0, state.doc.length, (from) => void out.push(state.doc.lineAt(from).text.trim()));
  return out;
};
const ALL = ['---', '| a | b |', '> [!note] Callout', '> | c |', '```mermaid', '$$', '<div>html</div>', '%%'];

describe('block widgets', () => {
  it('finds blocks at every depth', () => {
    expect(widgets(open(NOTE))).toEqual(ALL);
  });

  it('leaves the block with the cursor as source', () => {
    expect(widgets(open(NOTE, NOTE.indexOf('[!note]')))).toEqual(ALL.filter((x) => !x.includes('[!note]')));
    expect(widgets(open(NOTE, NOTE.indexOf('| 1')))).toEqual(ALL.filter((x) => x !== '| a | b |'));
  });

  it('keeps up with changes', () => {
    let state = open(NOTE);
    const type = (at: number, insert: string) => (state = state.update({ changes: { from: at, insert } }).state);
    type(NOTE.indexOf('text'), 'more ');
    expect(widgets(state)).toEqual(ALL);
    type(state.doc.length, '\n\n| x |\n| - |\n| y |\n\nlast');
    expect(widgets(state)).toEqual([...ALL, '| x |']);
    state = state.update({ changes: { from: 0, to: 4 } }).state;
    expect(widgets(state)).toEqual([...ALL.slice(1), '| x |']);
  });
});
