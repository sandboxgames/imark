// Appearance panel: light / dark, theme, text size, line height, text width and
// diagram size. Every change is applied at once and stored in the VS Code settings.
import type { DiagramSize, EditorConfig, ThemeMode } from '../../shared/protocol';
import { LIMITS, type SettingKey, type SettingValue } from '../../shared/settings';
import { t, type MessageKey } from '../i18n';
import { svgIconElement } from '../render/icons';
import { h, iconButton } from './dom';

export interface AppearanceState {
  config: EditorConfig;
  /** Preference in effect (`auto` for the theme "Follow VS Code"). */
  mode: ThemeMode;
  theme: string;
  /** Computed text size and line height, shown while the theme's defaults are used. */
  fontSize: number;
  lineHeight: number;
}

export interface AppearanceOptions {
  anchor: HTMLElement;
  /** Move the focus into the panel (opened from the keyboard). */
  focus: boolean;
  getState(): AppearanceState;
  onSet(values: Partial<Record<SettingKey, SettingValue>>): void;
  onSelectTheme(): void;
  onAllSettings(): void;
}

/** Text width presets. `full` turns the readable line width off. */
const WIDTHS = [
  { id: 'narrow', label: 'look.narrow', width: 600 },
  { id: 'default', label: 'look.default', width: 0 },
  { id: 'wide', label: 'look.wide', width: 960 },
  { id: 'full', label: 'look.full', width: -1 },
] as const;

let current: { el: HTMLElement; anchor: HTMLElement; refresh(): void; close(): void } | null = null;

export function appearanceAnchor(): HTMLElement | null {
  return current?.anchor ?? null;
}

export function closeAppearance(): void {
  current?.close();
}

/** Update the controls after a setting or the theme has changed. */
export function refreshAppearance(): void {
  current?.refresh();
}

export function openAppearance(opts: AppearanceOptions): void {
  closeAppearance();
  const el = h('div', 'menu imark-menu imark-popover');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', t('look.title'));
  const refreshers: (() => void)[] = [];

  const row = (label: MessageKey, control: HTMLElement) => {
    const r = h('div', 'imark-look-row', h('div', 'imark-look-label', t(label)), control);
    el.appendChild(r);
  };

  const segmented = <T extends string>(label: MessageKey, items: { id: T; label: MessageKey; icon?: string }[], active: () => T | null, pick: (id: T) => void) => {
    const group = h('div', 'imark-segmented');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', t(label));
    const buttons = items.map((item) => {
      const b = h('button', 'imark-segment');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      if (item.icon) b.append(svgIconElement(item.icon));
      b.append(h('span', '', t(item.label)));
      b.addEventListener('click', () => pick(item.id));
      group.appendChild(b);
      return b;
    });
    group.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = (i + step + items.length) % items.length;
      buttons[next].focus();
      pick(items[next].id);
    });
    refreshers.push(() => {
      const id = active();
      items.forEach((item, i) => {
        buttons[i].classList.toggle('is-active', item.id === id);
        buttons[i].setAttribute('aria-checked', String(item.id === id));
        buttons[i].tabIndex = item.id === id || (id === null && i === 0) ? 0 : -1;
      });
    });
    return group;
  };

  const stepper = (label: MessageKey, key: 'fontSize' | 'lineHeight', shown: () => number, format: (n: number) => string) => {
    const { min, max, step } = LIMITS[key];
    const change = (dir: 1 | -1) => {
      const next = Math.round((shown() + dir * step) * 100) / 100;
      opts.onSet({ [key]: Math.min(max, Math.max(min, next)) });
    };
    const less = iconButton({ icon: 'minus', label: `${t(label)}: ${t('look.decrease')}`, onClick: () => change(-1) });
    const more = iconButton({ icon: 'plus', label: `${t(label)}: ${t('look.increase')}`, onClick: () => change(1) });
    const reset = iconButton({ icon: 'rotate-ccw', label: t('look.reset'), cls: 'imark-look-reset', onClick: () => opts.onSet({ [key]: 0 }) });
    const value = h('span', 'imark-look-value');
    value.setAttribute('aria-live', 'polite');
    refreshers.push(() => {
      const n = shown();
      value.textContent = format(n);
      reset.el.classList.toggle('is-hidden', !opts.getState().config[key]);
      less.el.classList.toggle('is-disabled', n <= min);
      more.el.classList.toggle('is-disabled', n >= max);
    });
    return h('div', 'imark-stepper', reset.el, less.el, value, more.el);
  };

  el.appendChild(
    segmented<ThemeMode>(
      'look.mode',
      [
        { id: 'light', label: 'look.light', icon: 'sun' },
        { id: 'dark', label: 'look.dark', icon: 'moon' },
        { id: 'system', label: 'look.system', icon: 'monitor' },
        { id: 'auto', label: 'look.vscode', icon: 'code' },
      ],
      () => opts.getState().mode,
      (id) => opts.onSet({ themeMode: id }),
    ),
  );
  el.lastElementChild!.classList.add('mod-wide');

  const themeName = h('span', 'imark-look-theme');
  refreshers.push(() => {
    themeName.textContent = opts.getState().theme;
    themeName.title = opts.getState().theme;
  });
  const change = h('button', 'imark-text-button', t('look.change'));
  change.type = 'button';
  change.addEventListener('click', () => {
    closeAppearance();
    opts.onSelectTheme();
  });
  row('look.theme', h('div', 'imark-look-control', themeName, change));

  el.appendChild(h('div', 'menu-separator'));
  row(
    'look.fontSize',
    stepper('look.fontSize', 'fontSize', () => opts.getState().config.fontSize || opts.getState().fontSize, (n) => `${Math.round(n * 10) / 10}`),
  );
  row(
    'look.lineHeight',
    stepper('look.lineHeight', 'lineHeight', () => opts.getState().config.lineHeight || opts.getState().lineHeight, (n) => (Math.round(n * 100) / 100).toFixed(n * 10 === Math.round(n * 10) ? 1 : 2)),
  );
  row(
    'look.width',
    segmented(
      'look.width',
      WIDTHS.map(({ id, label }) => ({ id, label })),
      () => {
        const { readableLineWidth, lineWidth } = opts.getState().config;
        if (!readableLineWidth) return 'full';
        return WIDTHS.find((w) => w.width === lineWidth)?.id ?? null;
      },
      (id) => {
        const width = WIDTHS.find((w) => w.id === id)!.width;
        opts.onSet(width < 0 ? { readableLineWidth: false } : { readableLineWidth: true, lineWidth: width });
      },
    ),
  );
  row(
    'look.diagrams',
    segmented<DiagramSize>(
      'look.diagrams',
      [
        { id: 'small', label: 'look.small' },
        { id: 'medium', label: 'look.medium' },
        { id: 'large', label: 'look.large' },
        { id: 'full', label: 'look.fill' },
      ],
      () => opts.getState().config.diagramSize,
      (id) => opts.onSet({ diagramSize: id }),
    ),
  );
  el.appendChild(h('div', 'menu-separator'));
  const all = h('button', 'imark-text-button mod-block', t('look.all'));
  all.type = 'button';
  all.addEventListener('click', () => {
    closeAppearance();
    opts.onAllSettings();
  });
  el.appendChild(all);

  const refresh = () => refreshers.forEach((r) => r());
  refresh();

  const place = () => {
    const a = opts.anchor.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    el.style.left = `${Math.max(8, Math.min(a.right - r.width, window.innerWidth - r.width - 8))}px`;
    el.style.top = `${a.bottom + 4}px`;
  };
  // Clicking a control must not blur the editor's selection.
  el.addEventListener('mousedown', (e) => e.preventDefault());
  const onDown = (e: MouseEvent) => {
    const target = e.target as Node;
    if (!el.contains(target) && !opts.anchor.contains(target)) close();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    const inside = el.contains(document.activeElement);
    close();
    if (inside) opts.anchor.focus();
  };
  const close = () => {
    if (current?.el !== el) return;
    current = null;
    window.removeEventListener('mousedown', onDown, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', place);
    opts.anchor.setAttribute('aria-expanded', 'false');
    el.remove();
  };
  document.body.appendChild(el);
  place();
  window.addEventListener('mousedown', onDown, true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', place);
  opts.anchor.setAttribute('aria-expanded', 'true');
  current = { el, anchor: opts.anchor, refresh, close };
  if (opts.focus) el.querySelector<HTMLElement>('.imark-segment[tabindex="0"]')?.focus();
}
