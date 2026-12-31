import * as assert from 'node:assert';
import * as path from 'node:path';
import * as vscode from 'vscode';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wait until a condition holds, checking often. */
async function until(what: string, test: () => boolean, timeout = 10000) {
  for (const end = Date.now() + timeout; !test(); await wait(50)) assert.ok(Date.now() < end, `timed out waiting for: ${what}`);
}

const setting = <T>(section: string, key: string) => vscode.workspace.getConfiguration(section).get<T>(key);

suite('iMark extension', () => {
  test('activates and opens a Markdown file in the iMark custom editor', async () => {
    const ext = vscode.extensions.getExtension('PORTWAYLABS.imark');
    assert.ok(ext, 'extension should be present');
    const folder = vscode.workspace.workspaceFolders?.[0];
    assert.ok(folder, 'fixture workspace should be open');
    const uri = vscode.Uri.file(path.join(folder.uri.fsPath, 'note.md'));
    await vscode.commands.executeCommand('vscode.openWith', uri, 'imark.editor');
    await wait(1500);
    assert.ok(ext.isActive, 'extension should be active');
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    assert.ok(tab, 'a tab should be active');
    const input = tab.input as vscode.TabInputCustom;
    assert.strictEqual(input.viewType, 'imark.editor');
    assert.strictEqual(input.uri.fsPath, uri.fsPath);
  });

  test('external edits to the document do not break the session', async () => {
    const folder = vscode.workspace.workspaceFolders![0];
    const uri = vscode.Uri.file(path.join(folder.uri.fsPath, 'note.md'));
    const doc = await vscode.workspace.openTextDocument(uri);
    const edit = new vscode.WorkspaceEdit();
    edit.insert(uri, new vscode.Position(0, 0), '<!-- test -->\n');
    assert.ok(await vscode.workspace.applyEdit(edit));
    await wait(500);
    assert.ok(doc.getText().startsWith('<!-- test -->'));
    // revert
    const undo = new vscode.WorkspaceEdit();
    undo.delete(uri, new vscode.Range(new vscode.Position(0, 0), new vscode.Position(1, 0)));
    assert.ok(await vscode.workspace.applyEdit(undo));
    await wait(300);
    assert.ok(!doc.getText().startsWith('<!-- test -->'));
  });

  test('commands are registered', async () => {
    const cmds = await vscode.commands.getCommands(true);
    for (const c of ['imark.openInIMark', 'imark.openSource', 'imark.toggleReadingView', 'imark.toggleSourceMode', 'imark.toggleOutline', 'imark.toggleColorMode', 'imark.selectTheme', 'imark.importTheme', 'imark.removeTheme', 'imark.openThemesFolder', 'imark.reloadTheme', 'imark.toggleReadableLineWidth', 'imark.manageThemes', 'imark.browseThemes']) {
      assert.ok(cmds.includes(c), `${c} should be registered`);
    }
  });

  test('toggling the outline changes the user setting and back', async () => {
    assert.strictEqual(setting('imark.outline', 'visible'), true);
    await vscode.commands.executeCommand('imark.toggleOutline');
    await until('outline hidden', () => setting('imark.outline', 'visible') === false);
    await vscode.commands.executeCommand('imark.toggleOutline');
    await until('outline shown', () => setting('imark.outline', 'visible') === true);
    // The default is not written to settings.json.
    assert.strictEqual(vscode.workspace.getConfiguration('imark.outline').inspect('visible')?.globalValue, undefined);
  });

  test('switching between light and dark does not depend on the VS Code theme', async () => {
    const mode = () => setting<string>('imark.theme', 'mode');
    const vscodeTheme = setting('workbench', 'colorTheme');
    assert.strictEqual(mode(), 'system');
    await vscode.commands.executeCommand('imark.toggleColorMode');
    await until('a fixed mode', () => mode() === 'light' || mode() === 'dark');
    const first = mode();
    await vscode.commands.executeCommand('imark.toggleColorMode');
    await until('the other mode', () => mode() !== first);
    assert.deepStrictEqual([first, mode()].sort(), ['dark', 'light']);
    assert.strictEqual(setting('workbench', 'colorTheme'), vscodeTheme);
    await vscode.workspace.getConfiguration('imark.theme').update('mode', undefined, vscode.ConfigurationTarget.Global);
  });

  test('theme manager panel opens', async () => {
    await vscode.commands.executeCommand('imark.manageThemes');
    await wait(800);
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    assert.ok(tab, 'a tab should be active');
    assert.ok(tab.input instanceof vscode.TabInputWebview, 'the theme manager is a webview panel');
    assert.match((tab.input as vscode.TabInputWebview).viewType, /imark\.themes$/);
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
  });
});
