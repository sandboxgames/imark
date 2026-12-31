// Chinese, Japanese and Korean text reads better with more space between the lines
// than most themes give it (they are made for Latin text).

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const LATIN_WORD = /\p{Script=Latin}+/gu;

/** Whether a note is mostly CJK text; a note with hardly any text goes by the UI language. */
export function isMostlyCjk(text: string, locale: string): boolean {
  const sample = text.slice(0, 20000);
  const cjk = sample.match(CJK)?.length ?? 0;
  const words = sample.match(LATIN_WORD)?.length ?? 0;
  return cjk + words < 20 ? /^(?:zh|ja|ko)\b/i.test(locale) : cjk > words;
}
