import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkSetting, clampSetting, LIMITS, WEBVIEW_SETTINGS } from '../../src/shared/settings';

const read = (file: string) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
const manifest = read('package.json');
const properties: Record<string, Record<string, unknown>> = Object.assign({}, ...manifest.contributes.configuration.map((g: { properties: object }) => g.properties));

describe('settings changed from the webview', () => {
  it('accepts known settings with valid values only', () => {
    expect(checkSetting('themeMode', 'dark')).toBe('dark');
    expect(checkSetting('themeMode', 'purple')).toBeUndefined();
    expect(checkSetting('outlineVisible', false)).toBe(false);
    expect(checkSetting('outlineVisible', 'false')).toBeUndefined();
    expect(checkSetting('diagramSize', 'small')).toBe('small');
    expect(checkSetting('theme.path', '/etc')).toBeUndefined();
    expect(checkSetting('constructor', 'x')).toBeUndefined();
    expect(checkSetting('fontSize', Number.NaN)).toBeUndefined();
    expect(checkSetting('fontSize', '16')).toBeUndefined();
  });

  it('keeps numbers inside their limits; 0 means the theme default', () => {
    expect(checkSetting('fontSize', 0)).toBe(0);
    expect(checkSetting('fontSize', 4)).toBe(LIMITS.fontSize.min);
    expect(checkSetting('fontSize', 99)).toBe(LIMITS.fontSize.max);
    expect(checkSetting('lineHeight', 1.7000000000000002)).toBe(1.7);
    expect(checkSetting('lineWidth', 750.6)).toBe(751);
    // The outline has no "theme default".
    expect(checkSetting('outlineWidth', 0)).toBe(LIMITS.outlineWidth.min);
  });

  it('falls back when settings.json holds something else', () => {
    expect(clampSetting('fontSize', 'big', 0)).toBe(0);
    expect(clampSetting('outlineWidth', 9999, 260)).toBe(LIMITS.outlineWidth.max);
    expect(clampSetting('outlineWidth', null, 260)).toBe(260);
  });

  it('agrees with the manifest', () => {
    for (const [key, spec] of Object.entries(WEBVIEW_SETTINGS)) {
      const property = properties[`${spec.section}.${spec.key}`];
      expect(property, key).toBeDefined();
      if (spec.type === 'enum') expect(property.enum, key).toEqual([...spec.values]);
      else expect(property.type, key).toBe('integer' in spec ? 'integer' : spec.type);
      if (spec.type === 'number' && !('zero' in spec)) expect([property.minimum, property.maximum], key).toEqual([spec.min, spec.max]);
      expect(checkSetting(key, property.default), `default of ${key}`).toBe(property.default);
    }
  });

  it('describes every setting and command in both languages', () => {
    const used = new Set([...JSON.stringify(manifest).matchAll(/"%([^%"]+)%"/g)].map((m) => m[1]));
    for (const file of ['package.nls.json', 'package.nls.zh-cn.json']) {
      const strings = Object.keys(read(file));
      expect([...used].filter((k) => !strings.includes(k)), `missing in ${file}`).toEqual([]);
      expect(strings.filter((k) => !used.has(k)), `unused in ${file}`).toEqual([]);
    }
    for (const [name, property] of Object.entries(properties)) {
      expect(property.description ?? property.markdownDescription, name).toMatch(/^%.+%$/);
      const texts = (property.enumDescriptions ?? property.markdownEnumDescriptions) as unknown[] | undefined;
      if (texts) expect(texts, name).toHaveLength((property.enum as unknown[]).length);
    }
  });
});
