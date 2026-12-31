// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { htmlToMarkdown } from '../../src/webview/markdown/htmlToMarkdown';

describe('pasted HTML', () => {
  it('leaves text without formatting to the plain text paste', () => {
    expect(htmlToMarkdown('<meta charset="utf-8"><span style="color: red">just text</span>')).toBeNull();
    expect(htmlToMarkdown('<div style="font-family: Menlo"><div><span style="color:#fff">const a = 1;</span></div></div>')).toBeNull();
  });

  it('converts headings, paragraphs and inline marks', () => {
    const html = '<h2><strong>Title</strong></h2><p>Some <b>bold</b>, <em>slanted</em>, <del>old</del>, <mark>marked</mark> and <code>a | b</code>.</p><p>Next<br>line</p><hr>';
    expect(htmlToMarkdown(html)).toBe('## Title\n\nSome **bold**, *slanted*, ~~old~~, ==marked== and `a | b`.\n\nNext\nline\n\n---');
  });

  it('keeps spaces outside the marks', () => {
    expect(htmlToMarkdown('<p>one<b> two </b>three <i></i>four</p>')).toBe('one **two** three four');
  });

  it('converts links and images', () => {
    const html = '<p><a href="https://a.example/x?y=1">Docs</a> <a href="https://a.example">https://a.example</a> <a href="javascript:alert(1)">no</a> <img src="https://a.example/i (1).png" alt="An [image]"><img src="data:image/png;base64,AAAA" alt="inline"></p>';
    expect(htmlToMarkdown(html)).toBe('[Docs](https://a.example/x?y=1) https://a.example no ![An image](<https://a.example/i (1).png>)inline');
  });

  it('converts nested lists, numbered lists and tasks', () => {
    const html = '<ul><li>one<ul><li>inner</li></ul></li><li><p>two</p><p>more</p></li></ul><ol start="3"><li>three</li><li>four</li></ol><ul><li><input type="checkbox" checked> done</li><li><input type="checkbox"> open</li></ul>';
    expect(htmlToMarkdown(html)).toBe('- one\n    - inner\n- two\n\n    more\n\n3. three\n4. four\n\n- [x] done\n- [ ] open');
  });

  it('converts code blocks with their language', () => {
    expect(htmlToMarkdown('<pre><code class="hljs language-js">const a = 1;\nif (a) b();\n</code></pre>')).toBe('```js\nconst a = 1;\nif (a) b();\n```');
    expect(htmlToMarkdown('<pre>```\nx\n```</pre>')).toBe('````\n```\nx\n```\n````');
  });

  it('converts tables and escapes pipes', () => {
    const html = '<table><thead><tr><th>Name</th><th align="right">Size</th></tr></thead><tbody><tr><td>a|b</td><td>1<br>2</td></tr><tr><td><b>c</b></td></tr></tbody></table>';
    expect(htmlToMarkdown(html)).toBe('| Name | Size |\n| --- | ---: |\n| a\\|b | 1<br>2 |\n| **c** |  |');
  });

  it('reads a table made for layout as text', () => {
    expect(htmlToMarkdown('<table><tr><td><h3>Head</h3><p>Body</p></td></tr></table>')).toBe('### Head\n\nBody');
  });

  it('converts quotes', () => {
    expect(htmlToMarkdown('<blockquote><p>a</p><p>b <b>c</b></p></blockquote>')).toBe('> a\n>\n> b **c**');
  });

  it('understands Google Docs, which wraps everything in a bold element that is not bold', () => {
    const html = '<b style="font-weight:normal;" id="docs-internal-guid-1"><p><span style="font-weight:400">plain </span><span style="font-weight:700">strong</span></p><p><span style="font-style:italic">slanted</span></p></b>';
    expect(htmlToMarkdown(html)).toBe('plain **strong**\n\n*slanted*');
  });

  it('takes the source of formulas', () => {
    const tex = (s: string) => `<span class="katex"><math><semantics><mrow></mrow><annotation encoding="application/x-tex">${s}</annotation></semantics></math><span class="katex-html" aria-hidden="true">x</span></span>`;
    expect(htmlToMarkdown(`<p>So ${tex('a^2')} holds.</p>`)).toBe('So $a^2$ holds.');
    expect(htmlToMarkdown(`<p>Then</p><span class="katex-display">${tex('b_1')}</span>`)).toBe('Then\n\n$$\nb_1\n$$');
  });

  it('escapes text that looks like Markdown', () => {
    expect(htmlToMarkdown('<p># not a heading</p><p>1. not a list</p><p>2 * 3 * 4, snake_case and _x_, &lt;b&gt; <b>!</b></p>')).toBe('\\# not a heading\n\n1\\. not a list\n\n2 \\* 3 \\* 4, snake_case and \\_x\\_, \\<b> **!**');
  });

  it('drops scripts and styles', () => {
    expect(htmlToMarkdown('<style>p{}</style><p><b>a</b><script>alert(1)</script></p>')).toBe('**a**');
  });
});
