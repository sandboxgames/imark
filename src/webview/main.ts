// Webview entry point: builds the Obsidian-like DOM shell, hosts the CodeMirror
// editor, the reading view and the outline, and keeps the document in sync with
// VS Code.
import { closeSearchPanel, getSearchQuery, openSearchPanel, searchPanelOpen, setSearchQuery } from '@codemirror/search';
import type { Text } from '@codemirror/state';
import type { ViewUpdate } from '@codemirror/view';
import type {
  DocumentInfo,
  EditorConfig,
  EditorMode,
  FileContentMessage,
  HostMessage,
  InitMessage,
  RunCommandMessage,
  TextChange,
  ThemeInfo,
  ThemeMode,
} from '../shared/protocol';
import { diffChange } from '../shared/protocol';
import { parseTarget } from '../shared/linkResolve';
import type { SettingKey, SettingValue } from '../shared/settings';
import { onSystemColorChange, resolveDark } from './colorMode';
import { host } from './host';
import { setLocale, t } from './i18n';
import { LinkResolver } from './links';
import { createEditor, externalChange, type EditorHandle } from './editor/createEditor';
import { foldAllHeadings, hasFolds, unfoldEverything } from './editor/folding';
import type { WidgetContext } from './editor/widgets';
import { findHeading, headingAtLine, headingsOf, type Heading } from './markdown/headings';
import { isMostlyCjk } from './markdown/script';
import { renderMarkdown } from './render/markdownIt';
import { hydrateRendered } from './render/hydrate';
import { updateDiagramTheme } from './render/mermaid';
import { checkAndRepair, clearRepairs, waitForStylesheets, type HealthTargets, type ThemeProblem } from './render/themeHealth';
import { ReadingBlocks } from './render/readingBlocks';
import { ReadingSearch } from './render/readingSearch';
import { appearanceAnchor, closeAppearance, openAppearance, refreshAppearance } from './ui/appearance';
import { escapeHtml, h } from './ui/dom';
import { createHeader, type HeaderHandle } from './ui/header';
import { closeMenu, menuAnchor, openMenu, shortcutLabel, type MenuEntry } from './ui/menu';
import { createOutline, type OutlineHandle } from './ui/outline';
import { showThemeNotice, hideThemeNotice } from './ui/themeNotice';

interface SavedState {
  mode?: EditorMode;
  /** Editing mode to return to from the reading view. */
  editMode?: 'live' | 'source';
}

const platformClass: Record<string, string> = { mac: 'mod-macos', win: 'mod-windows', linux: 'mod-linux' };

/** Below this text width the outline floats above the note instead of sitting beside it. */
const MIN_TEXT_WIDTH = 440;
/** How long a setting changed here wins over (older) values sent by the host. */
const PENDING_MS = 3000;

class App {
  root!: HTMLElement;
  workspace!: HTMLElement;
  leafContent!: HTMLElement;
  viewContent!: HTMLElement;
  sourceView!: HTMLElement;
  readingView!: HTMLElement;
  /** Scroll container of the reading view (`.markdown-preview-view`). */
  preview!: HTMLElement;
  readingSizer!: HTMLElement;
  header: HeaderHandle | null = null;
  outline: OutlineHandle | null = null;
  editor: EditorHandle | null = null;
  resolver: LinkResolver | null = null;
  config!: EditorConfig;
  doc!: DocumentInfo;
  mode: EditorMode = 'live';
  editMode: 'live' | 'source' = 'live';
  dark = false;
  gen = 0;
  theme: ThemeInfo | null = null;
  readingDirty = true;
  reading!: ReadingBlocks;
  readingSearch!: ReadingSearch;
  /** Scroll offset of the reading view right after it was aligned with the editor. */
  syncedScroll = -1;
  renderTimer: number | undefined;
  statsTimer: number | undefined;
  headingsTimer: number | undefined;
  readFileCache = new Map<string, Promise<string | null>>();
  headings: readonly Heading[] = [];
  /** Outline entry the user has just clicked; it stays marked until they scroll. */
  pinnedHeading = -1;
  spyScheduled = false;
  /** The outline has been opened on top of a narrow editor. */
  outlinePeek = false;
  /** Settings changed in the UI that the host has not confirmed yet. */
  pending = new Map<SettingKey, { value: SettingValue; until: number }>();
  settingsTimer: number | undefined;
  unsent = new Set<SettingKey>();
  /** Element that had the focus last. */
  lastFocus: HTMLElement | null = null;
  /** Bumped when other theme stylesheets are requested, so that superseded ones are dropped. */
  themeLoad = 0;
  /** Stylesheets of the current theme that could not be loaded. */
  themeFailed: string[] = [];
  /** Bumped on every theme or variant change so that stale health checks are dropped. */
  themeSeq = 0;
  /** View kinds ('editor' / 'reading') already checked for the current theme and variant. */
  themeChecked = new Set<string>();
  themeProblems: ThemeProblem[] = [];
  themeRepaired = new Set<string>();
  /** Problem kinds the user has already been told about for this theme. */
  themeNotified = new Set<string>();
  codeWrapKnown = false;

  constructor() {
    this.buildShell();
    host.onMessage((m) => this.onHostMessage(m));
    host.post({ type: 'ready' });
    window.addEventListener('focus', () => {
      host.post({ type: 'webviewFocus', focused: true });
      this.restoreFocus();
    });
    window.addEventListener('blur', () => host.post({ type: 'webviewFocus', focused: false }));
    document.addEventListener('focusin', (e) => (this.lastFocus = e.target as HTMLElement));
    onSystemColorChange(() => this.applyThemeMode());
    // `auto` follows VS Code's light/dark class.
    new MutationObserver(() => {
      if (this.theme?.mode === 'auto') this.applyThemeMode();
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('resize', () => this.layoutOutline());
    window.addEventListener('mousedown', (e) => this.dismissPeek(e.target as Node), true);
    // On the document, so that a handled key does not reach the window (see `own` in createEditor.ts).
    document.addEventListener('keydown', (e) => this.onKeyDown(e));
    new ResizeObserver(() => {
      document.body.style.setProperty('--imark-view-width', `${this.viewContent.clientWidth}px`);
    }).observe(this.viewContent);
  }

  // ---- DOM -----------------------------------------------------------------------

  buildShell() {
    this.sourceView = h('div', 'markdown-source-view cm-s-obsidian mod-cm6 node-insert-event is-live-preview is-folding show-properties');
    this.readingSizer = h('div', 'markdown-preview-sizer markdown-preview-section');
    this.preview = h(
      'div',
      'markdown-preview-view markdown-rendered node-insert-event allow-fold-headings show-indentation-guide allow-fold-lists show-properties show-frontmatter',
      this.readingSizer,
    );
    this.preview.setAttribute('tabindex', '-1');
    this.readingView = h('div', 'markdown-reading-view', this.preview);
    this.readingView.style.display = 'none';
    this.viewContent = h('div', 'view-content', this.sourceView, this.readingView);
    this.leafContent = h('div', 'workspace-leaf-content', this.viewContent);
    this.leafContent.setAttribute('data-type', 'markdown');
    this.leafContent.setAttribute('data-mode', 'source');
    const split = h(
      'div',
      'workspace-split mod-vertical mod-root',
      h('div', 'workspace-tabs mod-top mod-top-left-space mod-top-right-space', h('div', 'workspace-tab-container', h('div', 'workspace-leaf mod-active', this.leafContent))),
    );
    this.workspace = h('div', 'workspace', split);
    this.root = h('div', 'app-container', h('div', 'horizontal-main-container', this.workspace));
    document.body.appendChild(this.root);
    this.root.addEventListener('click', (e) => this.onRenderedClick(e));
    this.reading = new ReadingBlocks(this.preview, this.readingSizer, () => this.scheduleSpy());
    this.readingSearch = new ReadingSearch({
      view: this.readingView,
      scroller: this.preview,
      sizer: this.readingSizer,
      getQuery: () => getSearchQuery(this.editor!.view.state),
      setQuery: (query) => this.editor?.view.dispatch({ effects: setSearchQuery.of(query) }),
      reveal: (el) => this.reading.reveal(el),
    });
    this.preview.addEventListener('scroll', () => this.scheduleSpy(), { passive: true });
    this.preview.addEventListener('contextmenu', (e) => this.openReadingMenu(e));
    // Header and outline have no menu; VS Code would offer to cut and paste there.
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    for (const type of ['wheel', 'pointerdown', 'keydown'] as const) {
      this.viewContent.addEventListener(type, () => (this.pinnedHeading = -1), { capture: true, passive: true });
    }
  }

  // ---- messages --------------------------------------------------------------------

  onHostMessage(msg: HostMessage) {
    switch (msg.type) {
      case 'init':
        this.init(msg);
        break;
      case 'update':
        this.applyExternal(msg.text, msg.gen);
        break;
      case 'theme':
        this.applyTheme(msg.theme);
        break;
      case 'config':
        this.applyConfig(this.withPending(msg.config));
        break;
      case 'setMode':
        this.setMode(msg.mode);
        break;
      case 'toggleReading':
        this.toggleReading();
        break;
      case 'toggleSource':
        this.toggleSource();
        break;
      case 'toggleColorMode':
        this.toggleColorMode();
        break;
      case 'toggleOutline':
        this.toggleOutline();
        break;
      case 'reveal':
        this.reveal(msg.target);
        break;
      case 'fileIndex':
        if (this.resolver) {
          this.resolver.setFiles(msg.files);
          this.readFileCache.clear();
          this.editor?.setWidgetContext(this.widgetContext());
          this.invalidateReading();
        }
        break;
      case 'documentInfo':
        this.doc = msg.doc;
        if (this.resolver) this.resolver.doc = msg.doc;
        this.editor?.setTitle(msg.doc.title);
        this.header?.update({ title: msg.doc.title });
        this.invalidateReading();
        break;
      case 'focus':
        this.focusText();
        break;
    }
  }

  init(msg: InitMessage) {
    if (this.editor) this.reset();
    this.config = msg.config;
    this.doc = msg.doc;
    this.gen = msg.gen;
    this.resolver = new LinkResolver(msg.roots, msg.doc, msg.files);
    document.documentElement.lang = setLocale(msg.config.locale);
    document.body.classList.add('imark', platformClass[msg.config.platform] ?? 'mod-linux');
    document.body.classList.toggle('imark-cjk', isMostlyCjk(msg.text, msg.config.locale));

    const saved = host.getState<SavedState>();
    const mode = saved?.mode ?? msg.config.mode;
    this.editMode = mode === 'reading' ? (saved?.editMode ?? 'live') : mode;

    this.header = createHeader({
      title: msg.doc.title,
      mode,
      dark: this.dark,
      outline: msg.config.outlineVisible,
      onToggleColor: () => this.toggleColorMode(),
      onAppearance: (anchor, viaKeyboard) => this.toggleAppearance(anchor, viaKeyboard),
      onToggleReading: () => this.toggleReading(),
      onToggleOutline: () => this.toggleOutline(),
      onMenu: (anchor) => this.openHeaderMenu(anchor),
    });
    this.leafContent.insertBefore(this.header.el, this.viewContent);
    this.outline = createOutline({
      width: msg.config.outlineWidth,
      onSelect: (index) => this.goToHeading(index),
      onClose: () => this.toggleOutline(false),
      onResize: (width) => this.setSettings({ outlineWidth: width }),
    });
    this.workspace.appendChild(this.outline.el);
    this.applyTheme(msg.theme);

    this.editor = createEditor({
      parent: this.sourceView,
      doc: msg.text,
      config: msg.config,
      title: msg.doc.title,
      live: this.editMode === 'live',
      widgetCtx: this.widgetContext(),
      getResolver: () => this.resolver,
      actions: {
        toggleReading: () => this.toggleReading(),
        toggleSource: () => this.toggleSource(),
        followLink: () => false,
      },
      onUpdate: (u) => this.onEditorUpdate(u),
      openLink: (kind, target) => this.openLink(kind, target),
      readFile: (target) => this.readFile(target),
    });
    this.editor.view.scrollDOM.addEventListener('scroll', () => this.scheduleSpy(), { passive: true });
    this.applyConfig(msg.config, true);
    this.setMode(mode, true);
    this.updateHeadings();
    this.postStats();
    // Opened with a single click in the Explorer, the note does not take the focus from it.
    if (document.hasFocus()) this.focusText();
  }

  /** Put the focus into the text of the visible view. */
  focusText() {
    if (this.mode === 'reading') this.preview.focus({ preventScroll: true });
    else this.editor?.view.focus();
  }

  /**
   * VS Code gives the focus back to the page as a whole, for example when the command
   * palette is closed or this tab is selected again: put it where it was.
   */
  restoreFocus() {
    // After a click it is on its way to the element that was clicked.
    window.setTimeout(() => {
      if (!document.hasFocus() || (document.activeElement && document.activeElement !== document.body)) return;
      const last = this.lastFocus;
      if (last?.isConnected && last.getClientRects().length) last.focus({ preventScroll: true });
      else this.focusText();
    });
  }

  /** The host has reloaded this webview's data: drop the UI built for the previous `init`. */
  reset() {
    this.editor?.view.destroy();
    this.editor = null;
    this.sourceView.replaceChildren();
    this.header?.el.remove();
    this.outline?.el.remove();
    this.readingDirty = true;
  }

  widgetContext(): WidgetContext {
    return {
      resolver: this.resolver!,
      openLink: (href) => this.openLink('url', href),
      openWikilink: (target) => this.openLink('wikilink', target),
      readFile: (target) => this.readFile(target),
    };
  }

  readFile(target: string): Promise<string | null> {
    let p = this.readFileCache.get(target);
    if (!p) {
      p = host
        .request<FileContentMessage>((id) => ({ type: 'readFile', id, target }))
        .then((m) => m.text)
        .catch(() => null);
      this.readFileCache.set(target, p);
    }
    return p;
  }

  openLink(kind: 'url' | 'wikilink' | 'tag', target: string) {
    if (kind === 'tag') {
      host.post({ type: 'searchTag', tag: target });
      return;
    }
    if (kind === 'wikilink') {
      const { path, heading, block } = parseTarget(target);
      if (!path) this.reveal(block !== null ? `^${block}` : (heading ?? ''));
      else host.post({ type: 'openWikilink', target });
      return;
    }
    if (target.startsWith('#')) this.reveal(target.slice(1));
    else host.post({ type: 'openLink', href: target });
  }

  // ---- sync -------------------------------------------------------------------------

  onEditorUpdate(u: ViewUpdate) {
    if (!u.docChanged) return;
    const external = u.transactions.some((tr) => tr.annotation(externalChange));
    if (!external) {
      const changes: TextChange[] = [];
      u.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
        changes.push({ from: fromA, to: toA, insert: inserted.toString() });
      });
      host.post({ type: 'edit', gen: this.gen, changes });
    }
    this.readFileCache.clear();
    this.readingDirty = true;
    if (this.mode === 'reading') this.scheduleRender();
    window.clearTimeout(this.headingsTimer);
    this.headingsTimer = window.setTimeout(() => this.updateHeadings(), 150);
    this.scheduleStats();
  }

  applyExternal(text: string, gen: number) {
    this.gen = gen;
    if (!this.editor) return;
    const view = this.editor.view;
    const current = view.state.doc.toString();
    const change = diffChange(current, text);
    if (!change) return;
    view.dispatch({ changes: change, annotations: externalChange.of(true) });
  }

  // ---- modes ---------------------------------------------------------------------------

  toggleReading() {
    this.setMode(this.mode === 'reading' ? this.editMode : 'reading');
  }

  toggleSource() {
    this.setMode(this.mode === 'source' ? 'live' : 'source');
  }

  setMode(mode: EditorMode, initial = false) {
    const prev = this.mode;
    if (!initial && prev === mode) return;
    const wasReading = prev === 'reading' && !initial;
    const line = initial ? -1 : wasReading ? this.reading.topLine() : (this.editor?.topLine() ?? -1);
    // Coming back without having scrolled: the editor is still where it was.
    const untouched = wasReading && Math.abs(this.preview.scrollTop - this.syncedScroll) < 2;
    const finding = !initial && (wasReading ? this.readingSearch.isOpen : !!this.editor && searchPanelOpen(this.editor.view.state));
    this.mode = mode;
    if (mode !== 'reading') this.editMode = mode;
    const saved = host.getState<SavedState>() ?? {};
    host.setState({ ...saved, mode, editMode: this.editMode });
    this.leafContent.setAttribute('data-mode', mode === 'reading' ? 'preview' : 'source');
    this.sourceView.classList.toggle('is-live-preview', this.editMode === 'live');
    this.header?.update({ mode });
    if (mode === 'reading') {
      this.sourceView.style.display = 'none';
      this.readingView.style.display = '';
      this.renderReading();
      if (line >= 0) this.reading.scrollToLine(line, 0);
      this.syncedScroll = this.preview.scrollTop;
      // The find bar stays open.
      if (finding) {
        closeSearchPanel(this.editor!.view);
        this.readingSearch.open(false);
      }
      if (!initial) this.preview.focus({ preventScroll: true });
    } else {
      this.readingView.style.display = 'none';
      this.sourceView.style.display = '';
      this.editor?.setLive(mode === 'live');
      if (wasReading && finding && this.editor) {
        this.readingSearch.close();
        const { view } = this.editor;
        const query = getSearchQuery(view.state);
        openSearchPanel(view);
        view.dispatch({ effects: setSearchQuery.of(query) }); // not the selected text
      }
      if (!initial) {
        this.editor?.view.focus();
        if (wasReading && !untouched && line >= 0) this.editor?.scrollToLine(line, { margin: 0 });
      }
    }
    this.pinnedHeading = -1;
    this.scheduleSpy();
    host.post({ type: 'modeChanged', mode });
    if (!initial) void nextFrames(2).then(() => this.checkThemeHealth());
  }

  scheduleRender() {
    window.clearTimeout(this.renderTimer);
    this.renderTimer = window.setTimeout(() => this.renderReading(), 150);
  }

  invalidateReading() {
    this.readingDirty = true;
    if (this.mode === 'reading') this.renderReading();
  }

  renderReading() {
    if (!this.editor || !this.resolver) return;
    if (!this.readingDirty && this.readingSizer.childElementCount) return;
    const doc = this.editor.view.state.doc;
    const ctx = { resolver: this.resolver, depth: 0 };
    const title = this.config.showInlineTitle ? `<div class="mod-header"><div class="inline-title" tabindex="-1">${escapeHtml(this.doc.title)}</div></div>` : '';
    this.readingSizer.innerHTML = `<div class="markdown-preview-pusher"></div>${title}${renderMarkdown(doc.toString(), ctx)}<div class="mod-footer"></div>`;
    hydrateRendered(this.readingSizer, ctx, (target) => this.readFile(target));
    this.reading.refresh(headingsOf(doc), doc.lines);
    this.readingDirty = false;
    if (!this.codeWrapKnown) this.checkCodeWrap();
  }

  /** Whether code is wrapped is up to the theme; see `imark-code-wraps` in imark-ui.css. */
  checkCodeWrap() {
    const pre = this.readingSizer.querySelector('pre');
    this.codeWrapKnown = pre !== null;
    if (pre) document.body.classList.toggle('imark-code-wraps', getComputedStyle(pre).whiteSpace !== 'pre');
  }

  onRenderedClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    const inRendered = target.closest('.markdown-rendered, .markdown-preview-view');
    if (!inRendered) return;
    const checkbox = target.closest<HTMLInputElement>('input.task-list-item-checkbox[data-line]');
    if (checkbox && this.editor && this.mode === 'reading') {
      e.preventDefault();
      const lineNo = parseInt(checkbox.getAttribute('data-line') ?? '-1', 10);
      const doc = this.editor.view.state.doc;
      if (lineNo >= 0 && lineNo < doc.lines) {
        const line = doc.line(lineNo + 1);
        const m = /^(\s*(?:[-*+]|\d+[.)])\s+\[)(.)\]/.exec(line.text);
        if (m) {
          const pos = line.from + m[1].length;
          this.editor.view.dispatch({ changes: { from: pos, to: pos + 1, insert: m[2] === ' ' ? 'x' : ' ' } });
        }
      }
      return;
    }
    const a = target.closest<HTMLAnchorElement>('a');
    if (a) {
      e.preventDefault();
      const href = a.getAttribute('href') ?? '';
      if (a.classList.contains('tag')) this.openLink('tag', a.textContent?.replace(/^#/, '') ?? '');
      else if (a.classList.contains('internal-link')) this.openLink('wikilink', a.getAttribute('data-href') ?? href);
      else if (href.startsWith('#')) {
        // Footnotes (and other rendered anchors) first, then the note's headings.
        const el = document.getElementById(href.slice(1));
        if (el) el.scrollIntoView({ block: 'center' });
        else this.reveal(href.slice(1));
      } else this.openLink('url', href);
      return;
    }
    const embedLink = target.closest<HTMLElement>('.markdown-embed-link');
    if (embedLink) {
      const src = embedLink.parentElement?.getAttribute('src');
      if (src) this.openLink('wikilink', src);
    }
  }

  // ---- outline and navigation --------------------------------------------------------------

  updateHeadings() {
    if (!this.editor || !this.outline) return;
    const { doc } = this.editor.view.state;
    this.headings = headingsOf(doc);
    this.outline.setHeadings(this.headings);
    this.updateActiveHeading();
    const own = startsWithTitle(doc, this.headings);
    this.sourceView.classList.toggle('imark-own-title', own);
    this.preview.classList.toggle('imark-own-title', own);
  }

  scheduleSpy() {
    if (this.spyScheduled) return;
    this.spyScheduled = true;
    requestAnimationFrame(() => {
      this.spyScheduled = false;
      this.updateActiveHeading();
    });
  }

  updateActiveHeading() {
    if (!this.outline || !this.editor || !this.outlineShown()) return;
    let index = this.pinnedHeading;
    if (index < 0) {
      const scroller = this.mode === 'reading' ? this.preview : this.editor.view.scrollDOM;
      const margin = Math.min(120, scroller.clientHeight * 0.2);
      const line = this.mode === 'reading' ? this.reading.topLine(margin) : this.editor.topLine(margin);
      index = headingAtLine(this.headings, line);
    }
    this.outline.setActive(index);
  }

  goToHeading(index: number) {
    const heading = this.headings[index];
    if (!heading) return;
    this.pinnedHeading = index;
    this.goToLine(heading.line);
    this.outline?.setActive(index);
    if (this.outlinePeek) this.toggleOutline(false);
  }

  /** Scroll the visible view to a line (zero-based) and highlight it for a moment. */
  goToLine(line: number) {
    if (!this.editor) return;
    if (this.mode === 'reading') {
      this.reading.scrollToLine(line, 12, true);
      this.preview.focus({ preventScroll: true });
    } else {
      this.editor.scrollToLine(line, { margin: 12, select: true, flash: true });
      this.editor.view.focus();
    }
  }

  /** Follow a link into this note: a heading (`Heading`, `A#B`, `anchor`) or `^block-id`. */
  reveal(target: string) {
    if (!this.editor || !target) return;
    const doc = this.editor.view.state.doc;
    if (target.startsWith('^')) {
      const id = target.slice(1).toLowerCase();
      for (let n = 1; n <= doc.lines; n++) {
        const m = /(?:^|\s)\^([A-Za-z0-9-]+)\s*$/.exec(doc.line(n).text);
        if (m && m[1].toLowerCase() === id) {
          this.goToLine(n - 1);
          return;
        }
      }
      return;
    }
    const index = findHeading(headingsOf(doc), target);
    if (index < 0) return;
    this.headings = headingsOf(doc);
    this.goToHeading(index);
  }

  isNarrow(): boolean {
    return window.innerWidth < this.config.outlineWidth + MIN_TEXT_WIDTH;
  }

  outlineShown(): boolean {
    return this.isNarrow() ? this.outlinePeek : this.config.outlineVisible;
  }

  toggleOutline(show = !this.outlineShown()) {
    if (!this.config) return;
    if (this.isNarrow()) {
      this.outlinePeek = show;
      this.layoutOutline();
    } else if (show !== this.config.outlineVisible) this.setSettings({ outlineVisible: show });
    if (!show && this.mode !== 'reading') this.editor?.view.focus();
  }

  dismissPeek(target: Node) {
    if (!this.outlinePeek || !this.isNarrow() || this.outline?.el.contains(target)) return;
    if (this.header?.el.contains(target)) return; // its buttons decide themselves
    this.outlinePeek = false;
    this.layoutOutline();
  }

  layoutOutline() {
    if (!this.outline || !this.config) return;
    const narrow = this.isNarrow();
    if (!narrow) this.outlinePeek = false;
    const shown = this.outlineShown();
    this.workspace.classList.toggle('imark-outline-overlay', narrow);
    this.outline.el.classList.toggle('is-collapsed', !shown);
    this.outline.setWidth(this.config.outlineWidth);
    this.header?.update({ outline: shown });
    if (shown) this.scheduleSpy();
  }

  // ---- header menu and appearance panel -------------------------------------------------------

  openHeaderMenu(anchor: HTMLElement) {
    if (menuAnchor() === anchor) {
      closeMenu();
      return;
    }
    closeAppearance();
    const command = (c: RunCommandMessage['command']) => () => host.post({ type: 'command', command: c });
    const look: MenuEntry[] = this.header?.showsLookButtons()
      ? []
      : [
          { icon: this.dark ? 'sun' : 'moon', label: t(this.dark ? 'header.toLight' : 'header.toDark'), action: () => this.toggleColorMode() },
          { icon: 'type', label: `${t('header.appearance')}…`, action: () => this.toggleAppearance(anchor, false) },
          'sep',
        ];
    const view = this.editor?.view;
    const editing = this.mode !== 'reading';
    const folded = editing ? !!view && hasFolds(view.state) : this.reading.hasFolds();
    openMenu(
      [
        { icon: 'edit', label: t('menu.livePreview'), checked: this.mode === 'live', action: () => this.setMode('live') },
        { icon: 'code', label: t('menu.sourceMode'), checked: this.mode === 'source', shortcut: shortcutLabel('Mod-/'), action: () => this.setMode('source') },
        { icon: 'book-open', label: t('menu.readingView'), checked: this.mode === 'reading', shortcut: shortcutLabel('Mod-e'), action: () => this.setMode('reading') },
        'sep',
        ...look,
        { icon: 'list-tree', label: t(this.outlineShown() ? 'header.hideOutline' : 'header.showOutline'), shortcut: shortcutLabel('Mod-Shift-o'), action: () => this.toggleOutline() },
        { icon: 'search', label: t('menu.find'), shortcut: shortcutLabel('Mod-f'), action: () => this.openFind() },
        {
          icon: folded ? 'chevrons-up-down' : 'chevrons-down-up',
          label: t(folded ? 'menu.unfoldAll' : 'menu.foldAll'),
          disabled: !this.headings.length && !folded,
          action: () => {
            if (!editing) this.reading.foldAll(!folded);
            else if (view) (folded ? unfoldEverything : foldAllHeadings)(view);
          },
        },
        'sep',
        { icon: 'palette', label: t('menu.selectTheme'), action: command('selectTheme') },
        { icon: 'folder', label: t('menu.manageThemes'), action: command('manageThemes') },
        'sep',
        { icon: 'file-text', label: t('menu.openSource'), action: command('openSource') },
        { icon: 'settings', label: t('menu.settings'), action: command('openSettings') },
      ],
      { anchor, align: 'end' },
    );
  }

  /** Right-click menu of the reading view. */
  openReadingMenu(e: MouseEvent) {
    if (e.defaultPrevented) return; // a diagram
    e.preventDefault();
    const link = (e.target as Element).closest<HTMLAnchorElement>('a');
    const y = e.clientY - this.preview.getBoundingClientRect().top;
    const line = this.reading.topLine(Math.max(1, y));
    openMenu(
      [
        ...(link ? [{ icon: 'link', label: t('edit.openLink'), action: () => link.click() }, 'sep' as const] : []),
        { icon: 'copy', label: t('edit.copy'), shortcut: shortcutLabel('Mod-c'), disabled: !window.getSelection()?.toString(), action: () => document.execCommand('copy') },
        { icon: 'text-select', label: t('edit.selectAll'), action: () => window.getSelection()?.selectAllChildren(this.readingSizer) },
        'sep',
        {
          icon: 'edit',
          label: t('edit.here'),
          disabled: line < 0,
          action: () => {
            this.setMode(this.editMode);
            this.editor?.scrollToLine(line, { margin: Math.max(12, y - 20), select: true });
          },
        },
      ],
      { x: e.clientX, y: e.clientY },
    );
  }

  openFind() {
    if (this.mode === 'reading') this.readingSearch.open();
    else if (this.editor) openSearchPanel(this.editor.view);
  }

  toggleAppearance(anchor: HTMLElement, focus: boolean) {
    if (appearanceAnchor() === anchor) {
      closeAppearance();
      return;
    }
    closeMenu();
    openAppearance({
      anchor,
      focus,
      getState: () => {
        const sample = getComputedStyle(this.mode === 'reading' ? this.preview : (this.sourceView.querySelector('.cm-content') ?? this.sourceView));
        const fontSize = parseFloat(sample.fontSize) || 16;
        const lineHeight = parseFloat(sample.lineHeight) / fontSize || 1.5;
        return {
          config: this.config,
          mode: this.theme?.mode ?? 'system',
          theme: this.theme?.name ?? '',
          fontSize,
          lineHeight: Math.round(lineHeight * 100) / 100,
        };
      },
      onSet: (values) => this.setSettings(values),
      onSelectTheme: () => host.post({ type: 'command', command: 'selectTheme' }),
      onAllSettings: () => host.post({ type: 'command', command: 'openSettings' }),
    });
  }

  /** Shortcuts while the focus is not in the text: reading view, table cells, outline, buttons. */
  onKeyDown(e: KeyboardEvent) {
    if (e.defaultPrevented || e.isComposing) return;
    const mod = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
    if (mod && e.key === 'e') this.toggleReading();
    else if (mod && e.key === '/') this.toggleSource();
    else if (mod && e.key === 'f') this.openFind();
    else if (this.readingSearch.onKeyDown(e)) {
      // Done.
    }
    else if (e.key === 'Escape' && this.outlinePeek) this.toggleOutline(false);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  // ---- settings changed in the UI ----------------------------------------------------------------

  /** Apply settings at once and have the host store them. */
  setSettings(values: Partial<Record<SettingKey, SettingValue>>) {
    const { themeMode, ...rest } = values;
    if (themeMode !== undefined) this.setColorMode(themeMode as ThemeMode);
    const keys = Object.keys(rest) as (keyof typeof rest)[];
    if (!keys.length) return;
    for (const key of keys) {
      this.pending.set(key, { value: rest[key]!, until: Date.now() + PENDING_MS });
      this.unsent.add(key);
    }
    this.applyConfig({ ...this.config, ...rest } as EditorConfig);
    // Repeated steps (text size, ...) are stored once.
    window.clearTimeout(this.settingsTimer);
    this.settingsTimer = window.setTimeout(() => {
      for (const key of this.unsent) {
        const value = this.pending.get(key)?.value;
        if (value !== undefined) host.post({ type: 'setSetting', key, value });
      }
      this.unsent.clear();
    }, 250);
  }

  /** Values changed here win over a config that was sent before the host had stored them. */
  withPending(cfg: EditorConfig): EditorConfig {
    const out: Record<string, unknown> = { ...cfg };
    for (const [key, p] of this.pending) {
      if (key === 'themeMode') continue; // part of the theme, see applyTheme
      if (!this.unsent.has(key) && (out[key] === p.value || Date.now() > p.until)) this.pending.delete(key);
      else out[key] = p.value;
    }
    return out as unknown as EditorConfig;
  }

  toggleColorMode() {
    this.setColorMode(this.dark ? 'light' : 'dark');
  }

  setColorMode(mode: ThemeMode) {
    if (!this.theme) return;
    this.pending.set('themeMode', { value: mode, until: Date.now() + PENDING_MS });
    host.post({ type: 'setSetting', key: 'themeMode', value: mode });
    this.theme = { ...this.theme, mode };
    this.applyThemeMode();
  }

  // ---- theme / config ---------------------------------------------------------------------

  applyTheme(incoming: ThemeInfo) {
    let theme = incoming;
    const wanted = this.pending.get('themeMode');
    if (wanted) {
      if (theme.mode === wanted.value || Date.now() > wanted.until) this.pending.delete('themeMode');
      else theme = { ...theme, mode: wanted.value as ThemeMode };
    }
    const prev = this.theme;
    this.theme = theme;
    document.body.classList.toggle('imark-vscode-bridge', theme.kind === 'vscode');
    document.body.classList.toggle('imark-guard-off', theme.protection === 'off');
    // The first theme's stylesheets are part of the page the host has built.
    const old = [...document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[data-imark-theme], style[data-imark-theme]')];
    const sheets = old.filter((n): n is HTMLLinkElement => n instanceof HTMLLinkElement);
    const loaded = sheets.map((n) => n.href);
    const css = old.find((n) => n instanceof HTMLStyleElement)?.textContent ?? '';
    const same = (prev?.revision ?? theme.revision) === theme.revision && loaded.join('\n') === theme.cssUris.map(absolute).join('\n') && css === theme.extraCss;
    if (!prev || same) this.applyThemeMode();
    refreshAppearance();
    if (same) {
      // Scripts run after the page's stylesheets have been loaded, or have failed to.
      if (!prev) this.themeFailed = sheets.filter((n) => !n.sheet).map((n) => n.href);
      if (!prev || prev.name !== theme.name || prev.protection !== theme.protection || prev.quietIssues !== theme.quietIssues) this.recheckTheme(true);
      return;
    }
    // Load the new stylesheets first and swap them in at once, so the note never shows unstyled.
    const links = theme.cssUris.map((href) => {
      const link = h('link');
      link.rel = 'stylesheet';
      link.href = href;
      return link;
    });
    const style = h('style');
    style.textContent = theme.extraCss;
    const added = [...links, style];
    for (const n of added) {
      n.setAttribute('data-imark-theme', '1');
      if (prev) n.media = 'not all';
      document.head.appendChild(n);
    }
    const load = ++this.themeLoad;
    void waitForStylesheets(links).then((failed) => {
      if (load !== this.themeLoad) {
        added.forEach((n) => n.remove());
        return;
      }
      old.forEach((n) => n.remove());
      for (const n of added) n.removeAttribute('media');
      this.themeFailed = failed;
      this.applyThemeMode();
      this.recheckTheme(true);
    });
  }

  // ---- theme health (see render/themeHealth.ts) --------------------------------------------

  /**
   * The theme (`isNew`) or its light/dark variant has changed: redraw what depends on
   * its colours and check again whether the note is usable with it.
   */
  recheckTheme(isNew: boolean) {
    const seq = ++this.themeSeq;
    clearRepairs();
    this.themeChecked.clear();
    this.themeRepaired.clear();
    this.themeProblems = this.themeFailed.map((href) => ({ kind: 'load', detail: t('problem.load', { file: decodeURIComponent(href.split('/').pop()?.split('?')[0] ?? href) }) }));
    if (isNew) {
      hideThemeNotice();
      this.themeNotified.clear();
    }
    void this.refreshDiagrams();
    void nextFrames(2).then(() => {
      if (seq !== this.themeSeq) return;
      this.checkThemeHealth();
      this.checkCodeWrap();
    });
  }

  healthTargets(): HealthTargets {
    if (this.mode === 'reading') {
      return { container: this.preview, content: this.readingSizer, sample: this.readingSizer.querySelector<HTMLElement>('p, li, h1, h2, h3, h4, h5, h6'), dark: this.dark };
    }
    const lines = this.sourceView.querySelectorAll<HTMLElement>('.cm-line');
    let sample: HTMLElement | null = null;
    for (const l of lines) {
      if (l.textContent?.trim() && !l.querySelector('.cm-widgetBuffer, .cm-embed-block')) {
        sample = l;
        break;
      }
    }
    return { container: this.sourceView, content: this.sourceView.querySelector<HTMLElement>('.cm-content'), sample, dark: this.dark };
  }

  /** Check the visible view once per theme and view kind; repair and report problems. */
  checkThemeHealth() {
    const theme = this.theme;
    if (!theme || (theme.protection ?? 'auto') !== 'auto' || !this.editor) return;
    const kind = this.mode === 'reading' ? 'reading' : 'editor';
    if (this.themeChecked.has(kind)) return;
    if (!this.root.isConnected || document.visibilityState === 'hidden' || !this.root.getBoundingClientRect().width) return; // retried on the next mode switch / theme change
    this.themeChecked.add(kind);
    const report = checkAndRepair(() => this.healthTargets());
    for (const k of report.repaired) this.themeRepaired.add(k);
    const known = new Set(this.themeProblems.map((p) => p.kind));
    for (const p of report.problems) {
      if (known.has(p.kind)) continue;
      known.add(p.kind);
      this.themeProblems.push(p);
    }
    if (!this.themeProblems.some((p) => !this.themeNotified.has(p.kind))) return;
    for (const p of this.themeProblems) this.themeNotified.add(p.kind);
    const repaired = [...this.themeRepaired];
    host.post({ type: 'themeIssue', theme: theme.name, problems: this.themeProblems.map((p) => p.detail), repaired, action: 'report' });
    if (theme.quietIssues) return;
    showThemeNotice({
      theme: theme.name,
      problems: this.themeProblems,
      repaired: this.themeRepaired,
      onSelectTheme: () => host.post({ type: 'command', command: 'selectTheme' }),
      onIgnore: () => host.post({ type: 'themeIssue', theme: theme.name, problems: [], repaired: [], action: 'ignore' }),
    });
  }

  applyThemeMode() {
    const dark = resolveDark(this.theme?.mode ?? 'system');
    const body = document.body.classList;
    const changed = this.dark !== dark || !(body.contains('theme-dark') || body.contains('theme-light'));
    this.dark = dark;
    body.toggle('theme-dark', dark);
    body.toggle('theme-light', !dark);
    this.header?.update({ dark });
    refreshAppearance();
    if (changed && this.editor) this.recheckTheme(false);
  }

  /** Redraw the diagrams when the colours or fonts they are drawn with have changed. */
  async refreshDiagrams() {
    if (!(await updateDiagramTheme(this.sourceView)) || !this.editor) return;
    this.editor.refreshWidgets();
    this.invalidateReading();
  }

  applyConfig(cfg: EditorConfig, initial = false) {
    const prev = this.config;
    this.config = cfg;
    for (const view of [this.sourceView, this.preview]) {
      view.classList.toggle('is-readable-line-width', cfg.readableLineWidth);
      view.classList.toggle('imark-wide-tables', cfg.wideTables);
      view.classList.toggle('imark-table-natural', cfg.tableLayout === 'natural');
    }
    this.sourceView.classList.toggle('imark-line-numbers', cfg.lineNumbers);
    const body = document.body;
    const override = (name: string, value: string) => {
      body.classList.toggle(`imark-${name}-override`, !!value);
      if (value) body.style.setProperty(`--imark-${name}-override`, value);
      else body.style.removeProperty(`--imark-${name}-override`);
    };
    override('font-size', cfg.fontSize > 0 ? `${cfg.fontSize}px` : '');
    override('line-height', cfg.lineHeight > 0 ? String(cfg.lineHeight) : '');
    override('line-width', cfg.lineWidth > 0 ? `${cfg.lineWidth}px` : '');
    override('font-family', cfg.fontFamily);
    body.dataset.imarkDiagrams = cfg.diagramSize;
    if (this.header) this.header.el.style.display = cfg.showHeader ? '' : 'none';
    this.layoutOutline();
    refreshAppearance();
    if (initial) return;
    this.editor?.setConfig(cfg);
    if (prev.fontFamily !== cfg.fontFamily) void this.refreshDiagrams();
    if (prev.showInlineTitle !== cfg.showInlineTitle) this.invalidateReading();
    this.scheduleSpy();
  }

  // ---- stats ----------------------------------------------------------------------------

  scheduleStats() {
    window.clearTimeout(this.statsTimer);
    this.statsTimer = window.setTimeout(() => this.postStats(), 400);
  }

  postStats() {
    if (!this.editor) return;
    const text = this.editor.view.state.doc.toString();
    const cjk = (text.match(/[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/g) ?? []).length;
    const words = (text.replace(/[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/g, ' ').match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) ?? []).length;
    host.post({ type: 'stats', words: words + cjk, characters: text.replace(/\s/g, '').length });
  }
}

/** Whether the first thing in the note (after the properties) is a level 1 heading. */
function startsWithTitle(doc: Text, headings: readonly Heading[]): boolean {
  if (headings[0]?.level !== 1) return false;
  let n = 1;
  if (/^---\s*$/.test(doc.line(1).text)) {
    for (n = 2; n <= doc.lines && !/^(?:---|\.\.\.)\s*$/.test(doc.line(n).text); n++);
    n++;
  }
  while (n <= headings[0].line && !doc.line(n).text.trim()) n++;
  return n === headings[0].line + 1;
}

function nextFrames(n: number): Promise<void> {
  return new Promise((resolve) => {
    const step = (left: number) => (left <= 0 ? resolve() : requestAnimationFrame(() => step(left - 1)));
    step(n);
  });
}

const absolute = (href: string) => new URL(href, document.baseURI).href;

const app = new App();
// Exposed for the browser harness / debugging.
(window as unknown as { imark: App }).imark = app;
