import * as vscode from 'vscode';
import * as path from 'node:path';
import { IMarkEditorProvider, VIEW_TYPE } from './editorProvider';
import { DEFAULT_THEME, ThemeManager, type ThemeEntry } from './themeManager';
import { FileIndex } from './fileIndex';
import { ThemeGallery } from './themeGallery';
import { t as tr } from './l10n';
import { updateSetting } from './settings';

export function activate(context: vscode.ExtensionContext): void {
  const themes = new ThemeManager(context);
  const files = new FileIndex();
  const provider = new IMarkEditorProvider(context, themes, files);
  context.subscriptions.push(
    themes,
    files,
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, provider, {
      // The find widget searches the reading view (the editor has its own search panel).
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: true,
    }),
  );

  const activeMarkdownUri = (uri?: vscode.Uri): vscode.Uri | undefined => {
    if (uri instanceof vscode.Uri) return uri;
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    const input = tab?.input as { uri?: vscode.Uri } | undefined;
    if (input?.uri) return input.uri;
    return provider.activeDocument?.uri ?? vscode.window.activeTextEditor?.document.uri;
  };

  const noEditor = () => void vscode.window.showInformationMessage(tr('iMark: no active iMark editor.', 'iMark：当前没有打开的 iMark 编辑器。'));

  // ---- Theme import ------------------------------------------------------------------

  async function importThemes(preset?: vscode.Uri[]): Promise<ThemeEntry[]> {
    const picked =
      preset ??
      (await vscode.window.showOpenDialog({
        title: tr('iMark: Import Obsidian theme(s)', 'iMark：导入 Obsidian 主题'),
        openLabel: tr('Import', '导入'),
        canSelectFiles: true,
        canSelectFolders: true,
        canSelectMany: true,
        defaultUri: themes.suggestedImportDir(provider.activeDocument?.uri),
        filters: { [tr('Theme / snippet CSS', '主题 / CSS 片段')]: ['css'], [tr('All files', '所有文件')]: ['*'] },
      }));
    if (!picked || !picked.length) return [];
    const result = await themes.importFrom(picked.map((u) => u.fsPath));
    if (!result.themes.length && !result.snippets.length) {
      void vscode.window.showWarningMessage(
        tr(
          'iMark: nothing to import. Pick a theme folder (containing theme.css), a themes folder, an Obsidian vault / .obsidian folder, or a .css snippet.',
          'iMark：没有可导入的内容。请选择主题文件夹（含 theme.css）、主题目录、Obsidian 库 / .obsidian 文件夹，或 .css 片段。',
        ),
      );
      return [];
    }
    const summary = [
      result.themes.length
        ? tr(
            `${result.themes.length} theme${result.themes.length > 1 ? 's' : ''} (${result.themes.map((t) => t.name).join(', ')})`,
            `${result.themes.length} 个主题（${result.themes.map((t) => t.name).join('、')}）`,
          )
        : '',
      result.snippets.length ? tr(`${result.snippets.length} snippet${result.snippets.length > 1 ? 's' : ''}`, `${result.snippets.length} 个片段`) : '',
    ]
      .filter(Boolean)
      .join(tr(' and ', '和 '));

    if (result.plan.appearance) {
      const a = result.plan.appearance;
      const details = [
        a.cssTheme ? tr(`theme "${a.cssTheme}"`, `主题“${a.cssTheme}”`) : '',
        a.theme ? tr(`base ${a.theme}`, `基础配色 ${a.theme}`) : '',
        a.accentColor ? tr(`accent ${a.accentColor}`, `强调色 ${a.accentColor}`) : '',
        a.enabledCssSnippets?.length ? tr(`${a.enabledCssSnippets.length} snippet(s)`, `${a.enabledCssSnippets.length} 个片段`) : '',
      ]
        .filter(Boolean)
        .join(tr(', ', '，'));
      const apply = tr('Apply appearance settings', '应用外观设置');
      const choice = await vscode.window.showInformationMessage(
        tr(
          `iMark imported ${summary}. This vault's appearance settings (${details}) can be applied to iMark as well.`,
          `iMark 已导入 ${summary}。还可以把这个库的外观设置（${details}）应用到 iMark。`,
        ),
        { modal: true },
        apply,
        tr('Just import', '只导入'),
      );
      if (choice === apply) {
        const applied = await themes.applyAppearance(result.plan, result);
        void vscode.window.showInformationMessage(
          tr(`iMark: applied ${applied.join(', ') || 'nothing'}.`, applied.length ? `iMark：已应用 ${applied.join('，')}。` : 'iMark：没有需要应用的设置。'),
        );
        return result.themes;
      }
    } else if (result.themes.length === 1) {
      const t = result.themes[0];
      const choice = await vscode.window.showInformationMessage(tr(`iMark imported ${summary}.`, `iMark 已导入 ${summary}。`), tr('Use this theme', '使用此主题'));
      if (choice) await themes.setTheme(t.id);
      return result.themes;
    } else if (result.snippets.length && !result.themes.length) {
      const names = result.snippets.map((s) => path.basename(s));
      const cfg = vscode.workspace.getConfiguration('imark.theme');
      const current = cfg.get<string[]>('snippets', []);
      const merged = [...new Set([...current, ...names])];
      await cfg.update('snippets', merged, themes.targetFor('snippets'));
      void vscode.window.showInformationMessage(tr(`iMark imported and enabled ${summary}.`, `iMark 已导入并启用 ${summary}。`));
      return [];
    }
    void vscode.window.showInformationMessage(tr(`iMark imported ${summary}.`, `iMark 已导入 ${summary}。`));
    return result.themes;
  }

  async function selectTheme(): Promise<void> {
    type Item = vscode.QuickPickItem & { value?: string; action?: 'import' | 'folder' | 'browse' | 'manage'; theme?: ThemeEntry };
    const removeButton: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('trash'), tooltip: tr('Remove this theme from iMark', '从 iMark 中删除此主题') };
    const build = (): Item[] => {
      const cfg = vscode.workspace.getConfiguration('imark.theme');
      let current = cfg.get<string>('name', DEFAULT_THEME);
      if (current === 'auto' || current === '') current = DEFAULT_THEME;
      const list = themes.listThemes();
      const themeItem = (t: ThemeEntry): Item => ({
        label: `$(symbol-color) ${t.name}`,
        description: [t.author ? `by ${t.author}` : '', t.version ?? '', t.origin === 'external' ? tr('(external folder)', '（外部目录）') : t.origin === 'bundled' ? tr('(built-in)', '（内置）') : ''].filter(Boolean).join(' · '),
        value: t.id,
        theme: t,
        buttons: t.origin === 'library' ? [removeButton] : [],
      });
      const items: Item[] = [
        { label: tr('Built-in', '内置'), kind: vscode.QuickPickItemKind.Separator },
        ...list.filter((t) => t.origin === 'bundled').map(themeItem),
        { label: `$(paintcan) ${tr('Obsidian default', 'Obsidian 默认')}`, description: tr('Obsidian default look', 'Obsidian 的默认外观'), value: 'obsidian' },
        { label: `$(color-mode) ${tr('Follow VS Code', '跟随 VS Code')}`, description: tr('use the colors of the VS Code color theme, light or dark included', '使用 VS Code 配色主题的颜色，明暗也随之变化'), value: 'vscode' },
      ];
      const imported = list.filter((t) => t.origin !== 'bundled');
      if (imported.length) {
        items.push({ label: tr('Imported themes', '已导入的主题'), kind: vscode.QuickPickItemKind.Separator });
        for (const t of imported) items.push(themeItem(t));
      }
      items.push(
        { label: '', kind: vscode.QuickPickItemKind.Separator },
        { label: `$(extensions) ${tr('Browse community themes…', '浏览社区主题…')}`, description: tr('download Obsidian community themes', '下载 Obsidian 社区主题'), action: 'browse' },
        { label: `$(settings-gear) ${tr('Manage themes…', '管理主题…')}`, description: tr('update, remove and clean up installed themes', '更新、删除和清理已安装的主题'), action: 'manage' },
        {
          label: `$(cloud-download) ${tr('Import theme…', '导入主题…')}`,
          description: tr('pick a theme folder, a themes folder, an Obsidian vault or a .css snippet', '选择主题文件夹、主题目录、Obsidian 库或 .css 片段'),
          action: 'import',
        },
        { label: `$(folder-opened) ${tr('Open iMark themes folder', '打开 iMark 主题库目录')}`, description: themes.libraryDir, action: 'folder' },
      );
      for (const it of items) if (it.value && it.value === current) it.description = [it.description, tr('current', '当前')].filter(Boolean).join(' · ');
      return items;
    };

    const qp = vscode.window.createQuickPick<Item>();
    qp.title = tr('iMark: Select theme', 'iMark：选择主题');
    qp.placeholder = tr("Themes are stored in iMark's own library; the selection is saved in VS Code settings", '主题保存在 iMark 自己的主题库中，所选主题记录在 VS Code 设置里');
    qp.matchOnDescription = true;
    qp.items = build();
    qp.onDidTriggerItemButton(async (e) => {
      const t = e.item.theme;
      if (!t) return;
      const remove = tr('Remove', '删除');
      const ok = await vscode.window.showWarningMessage(tr(`Remove theme "${t.name}" from iMark?`, `要从 iMark 中删除主题“${t.name}”吗？`), { modal: true }, remove);
      if (ok !== remove) return;
      await themes.removeTheme(t.id);
      const cfg = vscode.workspace.getConfiguration('imark.theme');
      if (cfg.get<string>('name') === t.id) await themes.setTheme(DEFAULT_THEME);
      qp.items = build();
    });
    qp.onDidAccept(async () => {
      const picked = qp.selectedItems[0];
      if (!picked) return;
      if (picked.action === 'import') {
        qp.hide();
        const imported = await importThemes();
        if (imported.length > 1) await selectTheme();
        return;
      }
      if (picked.action === 'browse' || picked.action === 'manage') {
        qp.hide();
        ThemeGallery.show(context, themes, { importThemes }, picked.action === 'browse' ? 'community' : 'installed');
        return;
      }
      if (picked.action === 'folder') {
        await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(themes.libraryDir));
        return;
      }
      if (picked.value) {
        await themes.setTheme(picked.value);
        qp.hide();
      }
    });
    qp.onDidHide(() => qp.dispose());
    qp.show();
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('imark.openInIMark', async (uri?: vscode.Uri) => {
      const target = activeMarkdownUri(uri);
      if (!target) return;
      await vscode.commands.executeCommand('vscode.openWith', target, VIEW_TYPE);
    }),
    vscode.commands.registerCommand('imark.openSource', async (uri?: vscode.Uri) => {
      const target = activeMarkdownUri(uri);
      if (!target) return;
      await vscode.commands.executeCommand('vscode.openWith', target, 'default');
    }),
    vscode.commands.registerCommand('imark.toggleReadingView', () => {
      if (!provider.postToActive({ type: 'toggleReading' })) noEditor();
    }),
    vscode.commands.registerCommand('imark.toggleSourceMode', () => {
      if (!provider.postToActive({ type: 'toggleSource' })) noEditor();
    }),
    vscode.commands.registerCommand('imark.toggleOutline', () => {
      if (!provider.postToActive({ type: 'toggleOutline' })) noEditor();
    }),
    vscode.commands.registerCommand('imark.toggleColorMode', async () => {
      // The editor knows which variant is showing (`system` depends on the OS).
      if (provider.postToActive({ type: 'toggleColorMode' })) return;
      const mode = themes.resolve().mode;
      const kind = vscode.window.activeColorTheme.kind;
      const dark = mode === 'dark' || (mode !== 'light' && (kind === vscode.ColorThemeKind.Dark || kind === vscode.ColorThemeKind.HighContrast));
      await themes.setMode(dark ? 'light' : 'dark');
    }),
    vscode.commands.registerCommand('imark.reloadTheme', () => themes.reload()),
    vscode.commands.registerCommand('imark.toggleReadableLineWidth', async () => {
      const current = vscode.workspace.getConfiguration('imark.editor').get<boolean>('readableLineWidth', true);
      await updateSetting('imark.editor', 'readableLineWidth', !current);
    }),
    vscode.commands.registerCommand('imark.selectTheme', () => selectTheme()),
    vscode.commands.registerCommand('imark.importTheme', (uri?: vscode.Uri) => importThemes(uri instanceof vscode.Uri ? [uri] : undefined)),
    vscode.commands.registerCommand('imark.removeTheme', async () => {
      const list = themes.listThemes().filter((t) => t.origin === 'library');
      if (!list.length) {
        void vscode.window.showInformationMessage(tr('iMark: no imported themes.', 'iMark：没有已导入的主题。'));
        return;
      }
      const picked = await vscode.window.showQuickPick(
        list.map((t) => ({ label: t.name, description: t.author ? `by ${t.author}` : '', detail: t.dir, id: t.id })),
        { title: tr('iMark: Remove theme', 'iMark：删除主题'), placeHolder: tr('Select a theme to remove from iMark', '选择要从 iMark 中删除的主题') },
      );
      if (!picked) return;
      await themes.removeTheme(picked.id);
      if (vscode.workspace.getConfiguration('imark.theme').get<string>('name') === picked.id) await themes.setTheme(DEFAULT_THEME);
    }),
    vscode.commands.registerCommand('imark.manageThemes', () => ThemeGallery.show(context, themes, { importThemes }, 'installed')),
    vscode.commands.registerCommand('imark.browseThemes', () => ThemeGallery.show(context, themes, { importThemes }, 'community')),
    vscode.commands.registerCommand('imark.openThemesFolder', () => vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(themes.libraryDir))),
  );
}

export function deactivate(): void {
  /* nothing */
}
