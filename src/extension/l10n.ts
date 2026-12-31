// Runtime strings of the extension host in English and Simplified Chinese.
// (Manifest strings live in package.nls*.json, the editor's own UI in webview/i18n.ts.)
import * as vscode from 'vscode';

export const isZh = (): boolean => vscode.env.language.toLowerCase().startsWith('zh');
export const t = (en: string, cn: string): string => (isZh() ? cn : en);
