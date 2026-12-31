import { describe, expect, it } from 'vitest';
import { isMostlyCjk } from '../../src/webview/markdown/script';

describe('line height for CJK notes', () => {
  it('goes by the text of the note', () => {
    expect(isMostlyCjk('这是一篇中文笔记，里面偶尔有 English words 和 `code`，但大部分内容仍然是中文。', 'en')).toBe(true);
    expect(isMostlyCjk('This note is written in English and only quotes 中文 once, so it keeps the line height that the theme has chosen for it.', 'zh-cn')).toBe(false);
    expect(isMostlyCjk('これは日本語のノートです。ひらがなとカタカナと漢字が混ざっています。', 'en')).toBe(true);
  });

  it('goes by the language of VS Code while the note is almost empty', () => {
    expect(isMostlyCjk('', 'zh-cn')).toBe(true);
    expect(isMostlyCjk('# TODO', 'ja')).toBe(true);
    expect(isMostlyCjk('# 标题', 'en')).toBe(false);
  });
});
