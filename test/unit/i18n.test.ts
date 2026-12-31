import { afterEach, describe, expect, it } from 'vitest';
import { MESSAGES, setLocale, t } from '../../src/webview/i18n';

const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('UI strings', () => {
  afterEach(() => void setLocale('en'));

  it('exist in both languages with the same placeholders', () => {
    const { en, zh } = MESSAGES;
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(zh[key].trim(), key).not.toBe('');
      expect(names(zh[key]), key).toEqual(names(en[key]));
    }
  });

  it('follow the display language of VS Code', () => {
    expect(setLocale('zh-cn')).toBe('zh-CN');
    expect(t('header.toDark')).toBe(MESSAGES.zh['header.toDark']);
    expect(setLocale('zh-tw')).toBe('zh-CN');
    expect(setLocale('de')).toBe('en');
    expect(t('header.toDark')).toBe('Switch to dark');
  });

  it('fill in variables and leave unknown ones alone', () => {
    expect(t('image.savingMany', { n: 3 })).toContain('3');
    expect(t('image.savingMany', {})).toContain('{n}');
  });
});
