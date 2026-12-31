// Writing iMark settings from the UI.
import * as vscode from 'vscode';
import { t } from './l10n';

/** Where a setting is written: the workspace when it is defined there, user settings otherwise. */
export function settingTarget(section: string, key: string, scope?: vscode.Uri): vscode.ConfigurationTarget {
  const info = vscode.workspace.getConfiguration(section, scope).inspect(key);
  if (info?.workspaceValue !== undefined) return vscode.ConfigurationTarget.Workspace;
  if (scope && info?.workspaceFolderValue !== undefined) return vscode.ConfigurationTarget.WorkspaceFolder;
  return vscode.ConfigurationTarget.Global;
}

/** Write a setting. A user setting that equals the default is removed, so settings.json stays short. */
export async function updateSetting(section: string, key: string, value: unknown, scope?: vscode.Uri): Promise<boolean> {
  const cfg = vscode.workspace.getConfiguration(section, scope);
  const target = settingTarget(section, key, scope);
  const isDefault = target === vscode.ConfigurationTarget.Global && cfg.inspect(key)?.defaultValue === value;
  try {
    await cfg.update(key, isDefault ? undefined : value, target);
    return true;
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    void vscode.window.showErrorMessage(t(`iMark: could not save ${section}.${key}: ${reason}`, `iMark：无法保存设置 ${section}.${key}：${reason}`));
    return false;
  }
}
