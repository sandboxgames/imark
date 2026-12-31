// Settings the webview may change (header buttons, appearance panel, outline).
// The webview only sends a short key and a value; this table maps the key to the
// VS Code setting and validates the value on both sides.
import type { DiagramSize, ThemeMode } from './protocol';

export const THEME_MODES: readonly ThemeMode[] = ['system', 'light', 'dark', 'auto'];
export const DIAGRAM_SIZES: readonly DiagramSize[] = ['small', 'medium', 'large', 'full'];

/** Limits shared by the manifest, the appearance panel and the validation. 0 always means "theme default". */
export const LIMITS = {
  fontSize: { min: 10, max: 32, step: 1 },
  lineHeight: { min: 1.2, max: 2.6, step: 0.1 },
  lineWidth: { min: 480, max: 1600, step: 20 },
  outlineWidth: { min: 180, max: 480, step: 1 },
} as const;

type Spec =
  | { section: string; key: string; type: 'boolean' }
  | { section: string; key: string; type: 'enum'; values: readonly string[] }
  | { section: string; key: string; type: 'number'; min: number; max: number; zero?: boolean; integer?: boolean };

export const WEBVIEW_SETTINGS = {
  themeMode: { section: 'imark.theme', key: 'mode', type: 'enum', values: THEME_MODES },
  fontSize: { section: 'imark.editor', key: 'fontSize', type: 'number', min: LIMITS.fontSize.min, max: LIMITS.fontSize.max, zero: true },
  lineHeight: { section: 'imark.editor', key: 'lineHeight', type: 'number', min: LIMITS.lineHeight.min, max: LIMITS.lineHeight.max, zero: true },
  lineWidth: { section: 'imark.editor', key: 'lineWidth', type: 'number', min: LIMITS.lineWidth.min, max: LIMITS.lineWidth.max, zero: true, integer: true },
  readableLineWidth: { section: 'imark.editor', key: 'readableLineWidth', type: 'boolean' },
  lineNumbers: { section: 'imark.editor', key: 'lineNumbers', type: 'boolean' },
  outlineVisible: { section: 'imark.outline', key: 'visible', type: 'boolean' },
  outlineWidth: { section: 'imark.outline', key: 'width', type: 'number', min: LIMITS.outlineWidth.min, max: LIMITS.outlineWidth.max, integer: true },
  diagramSize: { section: 'imark.diagram', key: 'size', type: 'enum', values: DIAGRAM_SIZES },
} as const satisfies Record<string, Spec>;

export type SettingKey = keyof typeof WEBVIEW_SETTINGS;
export type SettingValue = string | number | boolean;

/** Return the value to store (numbers are clamped), or `undefined` when key or value are not acceptable. */
export function checkSetting(key: string, value: unknown): SettingValue | undefined {
  if (!Object.prototype.hasOwnProperty.call(WEBVIEW_SETTINGS, key)) return undefined;
  const spec: Spec = WEBVIEW_SETTINGS[key as SettingKey];
  if (spec.type === 'boolean') return typeof value === 'boolean' ? value : undefined;
  if (spec.type === 'enum') return typeof value === 'string' && spec.values.includes(value) ? value : undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return normalizeNumber(spec, value);
}

function normalizeNumber(spec: Extract<Spec, { type: 'number' }>, value: number): number {
  if (spec.zero && value <= 0) return 0;
  const clamped = Math.min(spec.max, Math.max(spec.min, value));
  return spec.integer ? Math.round(clamped) : Math.round(clamped * 100) / 100;
}

/** Clamp a number read from the user's settings.json, which VS Code does not enforce. */
export function clampSetting(key: 'fontSize' | 'lineHeight' | 'lineWidth' | 'outlineWidth', value: unknown, fallback: number): number {
  const checked = checkSetting(key, value);
  return typeof checked === 'number' ? checked : fallback;
}
