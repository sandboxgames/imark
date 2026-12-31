// Which variant (light or dark) to show for a colour mode preference.
import type { ThemeMode } from '../shared/protocol';

const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

/** VS Code marks the webview body with vscode-dark / vscode-light / vscode-high-contrast(-light). */
export function vscodeIsDark(body: DOMTokenList = document.body.classList): boolean | null {
  if (body.contains('vscode-high-contrast-light') || body.contains('vscode-light')) return false;
  if (body.contains('vscode-dark') || body.contains('vscode-high-contrast')) return true;
  return null;
}

export function resolveDark(mode: ThemeMode, body: DOMTokenList = document.body.classList): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  if (mode === 'auto') return vscodeIsDark(body) ?? systemDark.matches;
  return systemDark.matches;
}

export function onSystemColorChange(listener: () => void): void {
  systemDark.addEventListener('change', listener);
}
