// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeMenu, openMenu, shortcutLabel, type MenuEntry } from '../../src/webview/ui/menu';

const menus = () => [...document.querySelectorAll('.imark-menu')];
const press = (key: string) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  document.body.dispatchEvent(e);
  return e;
};
const selected = () => document.querySelector('.imark-menu:last-of-type .menu-item.selected .menu-item-title')?.textContent;

describe('menu', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView ??= () => {};
  });
  afterEach(closeMenu);

  const entries = (action = vi.fn()): MenuEntry[] => [
    'sep',
    { label: 'First', action },
    { label: 'Off', disabled: true },
    'sep',
    'sep',
    { label: 'More', submenu: [{ label: 'Inner', action }] },
    { label: 'Last', checked: true, shortcut: 'X' },
    'sep',
  ];

  it('drops separators at the ends and doubled ones', () => {
    openMenu(entries(), { x: 10, y: 10 });
    expect([...menus()[0].children].map((c) => c.classList[0])).toEqual(['menu-item', 'menu-item', 'menu-separator', 'menu-item', 'menu-item']);
  });

  it('is used with the arrow keys and skips disabled entries', () => {
    const action = vi.fn();
    openMenu(entries(action), { x: 10, y: 10 });
    press('ArrowDown');
    expect(selected()).toBe('First');
    press('ArrowDown');
    expect(selected()).toBe('More');
    press('ArrowRight');
    expect(menus()).toHaveLength(2);
    expect(selected()).toBe('Inner');
    expect(press('Enter').defaultPrevented).toBe(true);
    expect(action).toHaveBeenCalledOnce();
    expect(menus()).toHaveLength(0);
  });

  it('starts at the end with the up key', () => {
    openMenu(entries(), { x: 10, y: 10 });
    press('ArrowUp');
    expect(selected()).toBe('Last');
  });

  it('closes on Escape, on typing and on a click elsewhere', () => {
    const onClose = vi.fn();
    openMenu(entries(), { x: 1, y: 1 }, { onClose });
    expect(press('Escape').defaultPrevented).toBe(true);
    openMenu(entries(), { x: 1, y: 1 }, { onClose });
    expect(press('a').defaultPrevented).toBe(false); // the letter goes to the editor
    openMenu(entries(), { x: 1, y: 1 }, { onClose });
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(menus()).toHaveLength(0);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('shows one menu at a time', () => {
    openMenu(entries(), { x: 1, y: 1 });
    openMenu(entries(), { x: 1, y: 1 });
    expect(menus()).toHaveLength(1);
  });

  it('writes shortcuts the way each system does', () => {
    expect(shortcutLabel('Mod-Shift-Enter', true)).toBe('⌘⇧↩');
    expect(shortcutLabel('Mod-Shift-Enter', false)).toBe('Ctrl+Shift+Enter');
    expect(shortcutLabel('Mod-Alt--', true)).toBe('⌘⌥-');
    expect(shortcutLabel('Mod-b', false)).toBe('Ctrl+B');
  });
});
