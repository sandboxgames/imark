// Browser harness: mocks the VS Code webview API so the editor can be
// developed and visually tested without VS Code.
import type { HostMessage, InitMessage, WebviewMessage, DiagramSize, EditorConfig, ThemeInfo, EditorMode, ThemeMode } from '../src/shared/protocol';
import { applyChanges } from '../src/shared/protocol';

declare global {
  interface Window {
    __imark: {
      shadow: string;
      gen: number;
      log: WebviewMessage[];
      send(msg: HostMessage): void;
      setTheme(name: string | null, mode?: ThemeMode): void;
      setMode(mode: EditorMode): void;
      external(text: string): void;
      ready: Promise<void>;
    };
  }
}

// URL parameters: doc, theme, dark=0|1|auto, mode, lang, outline=0, header=0, size, font, lh, width,
// wide=1 (no readable line width), lines=1, wide-tables=1, table=natural
const params = new URLSearchParams(location.search);
const docName = params.get('doc') ?? 'sample';
const state: Record<string, unknown> = {};
let gen = 1;
let shadow = '';
const log: WebviewMessage[] = [];
let resolveReady: () => void = () => {};
const ready = new Promise<void>((r) => (resolveReady = r));

const files = [
  { root: 0, path: 'dev/sample.md' },
  { root: 0, path: 'dev/long.md' },
  { root: 0, path: 'dev/long-image.svg' },
  { root: 0, path: 'dev/Another Note.md' },
  { root: 0, path: 'dev/notes/Deep Note.md' },
  { root: 0, path: 'media/icons/imark.png' },
];

const noteContents: Record<string, string> = {
  'Another Note': '# Another Note\n\nThis note is **embedded** from `dev/Another Note.md`.\n\n- [x] embedded task\n- item two\n',
  'Deep Note': '## Deep Note\n\nA note inside a folder, with a [[sample]] link back.\n',
};

let config: EditorConfig = {
  locale: params.get('lang') ?? 'zh-cn',
  mode: (params.get('mode') as EditorMode) || 'live',
  readableLineWidth: params.get('wide') ? false : true,
  lineWidth: Number(params.get('width') ?? 0),
  showInlineTitle: true,
  showHeader: params.get('header') !== '0',
  fontSize: Number(params.get('font') ?? 0),
  fontFamily: params.get('family') ?? '',
  lineHeight: Number(params.get('lh') ?? 0),
  lineNumbers: params.get('lines') === '1',
  spellcheck: false,
  autoPairMarkdown: true,
  convertPastedHtml: true,
  smartClickLinks: true,
  wideTables: params.get('wide-tables') === '1',
  tableLayout: params.get('table') === 'natural' ? 'natural' : 'fit',
  tabSize: 4,
  insertSpaces: true,
  attachmentLinkStyle: 'markdown',
  outlineVisible: params.get('outline') !== '0',
  outlineWidth: 260,
  diagramSize: (params.get('size') as DiagramSize) || 'medium',
  platform: 'mac',
};

const BUNDLED = ['Monokai Syntax'];

let themeName: string | null = params.get('theme');
let themeMode: ThemeMode = params.get('dark') === '0' ? 'light' : params.get('dark') === '1' ? 'dark' : params.get('dark') === 'auto' ? 'auto' : 'system';

function themeInfo(name: string | null, mode: ThemeMode = themeMode): ThemeInfo {
  themeName = name;
  themeMode = mode;
  if (!name) name = BUNDLED[0];
  if (BUNDLED.includes(name)) return { name, kind: 'theme', cssUris: [`/media/themes/${encodeURIComponent(name)}/theme.css`], mode, extraCss: '' };
  if (name === 'vscode') return { name: 'Follow VS Code', kind: 'vscode', cssUris: ['/media/css/vscode-bridge.css', '/dev/vscode-vars.css'], mode: 'auto', extraCss: '' };
  if (name === 'obsidian') return { name: 'Obsidian', kind: 'obsidian', cssUris: [], mode, extraCss: '' };
  return { name, kind: 'theme', cssUris: [`/themes/${encodeURIComponent(name)}/theme.css`], mode, extraCss: '' };
}

function send(msg: HostMessage) {
  window.postMessage(msg, '*');
}

async function init() {
  const res = await fetch(`/dev/${docName}.md`);
  shadow = await res.text();
  const init: InitMessage = {
    type: 'init',
    text: shadow,
    gen,
    doc: { fsPath: `/repo/dev/${docName}.md`, title: docName, root: 0, path: `dev/${docName}.md` },
    roots: [{ fsPath: '/repo', webviewUri: location.origin }],
    files,
    config,
    theme: themeInfo(themeName),
  };
  send(init);
  buildDevBar(themeName);
  resolveReady();
}

function handle(msg: WebviewMessage) {
  log.push(msg);
  switch (msg.type) {
    case 'ready':
      void init();
      break;
    case 'edit':
      if (msg.gen === gen) shadow = applyChanges(shadow, msg.changes.slice().sort((a, b) => a.from - b.from));
      break;
    case 'readFile': {
      const key = msg.target.replace(/^.*\//, '').replace(/\.md$/, '');
      setTimeout(() => send({ type: 'fileContent', id: msg.id, text: noteContents[key] ?? null }), 50);
      break;
    }
    case 'saveAttachment':
      setTimeout(() => send({ type: 'attachmentSaved', id: msg.id, relPath: `assets/${msg.name || 'Pasted image.png'}`, name: msg.name || 'Pasted image.png' }), 100);
      break;
    case 'stats': {
      const el = document.querySelector('#imark-devbar .stats');
      if (el) el.textContent = `${msg.words}w ${msg.characters}c`;
      break;
    }
    case 'setSetting':
      // Store it and answer like the extension does.
      setTimeout(() => {
        if (msg.key === 'themeMode') send({ type: 'theme', theme: themeInfo(themeName, msg.value as ThemeMode) });
        else {
          config = { ...config, [msg.key]: msg.value };
          send({ type: 'config', config });
        }
      }, 60);
      break;
    case 'openLink':
    case 'openWikilink':
    case 'searchTag':
    case 'command':
      console.log('[harness]', msg);
      break;
  }
}

(window as unknown as { acquireVsCodeApi: () => unknown }).acquireVsCodeApi = () => ({
  postMessage: (m: WebviewMessage) => handle(m),
  getState: () => state.value,
  setState: (v: unknown) => (state.value = v),
});

function buildDevBar(current: string | null) {
  const bar = document.createElement('div');
  bar.id = 'imark-devbar';
  const sel = document.createElement('select');
  const opt = (v: string, label = v) => {
    const o = document.createElement('option');
    o.value = v;
    o.textContent = label;
    sel.appendChild(o);
  };
  for (const b of BUNDLED) opt(b, `${b} (built-in)`);
  opt('vscode', 'Follow VS Code');
  opt('obsidian', 'Obsidian default');
  fetch('/themes/index.json')
    .then((r) => r.json())
    .then((names: string[]) => {
      for (const n of names) opt(n);
      sel.value = current ?? BUNDLED[0];
    });
  sel.addEventListener('change', () => {
    params.set('theme', sel.value);
    history.replaceState(null, '', `?${params}`);
    send({ type: 'theme', theme: themeInfo(sel.value) });
  });
  const dark = document.createElement('button');
  dark.textContent = 'light/dark';
  dark.addEventListener('click', () => {
    document.body.classList.toggle('vscode-dark');
    document.body.classList.toggle('vscode-light');
  });
  const modeSel = document.createElement('select');
  for (const m of ['live', 'source', 'reading']) {
    const o = document.createElement('option');
    o.value = m;
    o.textContent = m;
    modeSel.appendChild(o);
  }
  modeSel.value = config.mode;
  modeSel.addEventListener('change', () => send({ type: 'setMode', mode: modeSel.value as EditorMode }));
  const stats = document.createElement('span');
  stats.className = 'stats';
  bar.append(sel, dark, modeSel, stats);
  document.body.appendChild(bar);
}

window.__imark = {
  get shadow() {
    return shadow;
  },
  get gen() {
    return gen;
  },
  log,
  send,
  setTheme: (name, mode) => send({ type: 'theme', theme: themeInfo(name, mode ?? themeMode) }),
  setMode: (mode) => send({ type: 'setMode', mode }),
  external: (text) => {
    shadow = text;
    gen++;
    send({ type: 'update', text, gen });
  },
  ready,
};
