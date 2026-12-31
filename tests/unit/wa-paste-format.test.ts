// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { htmlToWa, looksLikeMarkdown, markdownToWa, pasteAsWa } from '@/lib/wa-paste-format';

const parser = () => new DOMParser();

describe('markdownToWa (copy button of ChatGPT, Claude, Gemini)', () => {
  it('turns bold, headings, lists and links into WhatsApp format', () => {
    const md = ['### Plan for Monday', '', '**Goal:** ship the *new* menu.', '', '* first', '* second with `code`', '1. one', '2. two', '', 'More in [the docs](https://example.com/docs).', '---', '> a quote', '~~old~~ new'].join('\n');
    expect(markdownToWa(md)).toBe(
      ['*Plan for Monday*', '', '*Goal:* ship the _new_ menu.', '', '- first', '- second with `code`', '1. one', '2. two', '', 'More in the docs (https://example.com/docs).', '', '> a quote', '~old~ new'].join('\n'),
    );
  });

  it('leaves code blocks and inline code alone', () => {
    const md = ['**Run:**', '```bash', 'echo **not bold** # no heading', '```', 'Use `**x**` literally'].join('\n');
    expect(markdownToWa(md)).toBe(['*Run:*', '```', 'echo **not bold** # no heading', '```', 'Use `**x**` literally'].join('\n'));
  });

  it('keeps a link whose label is the url, and does not touch snake_case or 2*3*4', () => {
    expect(markdownToWa('**See** [https://x.io/a](https://x.io/a) my_var_name 2*3*4 __init__')).toBe('*See* https://x.io/a my_var_name 2*3*4 __init__');
  });

  it('only fires on real Markdown signs', () => {
    expect(looksLikeMarkdown('hola *che* cómo va')).toBe(false);
    expect(looksLikeMarkdown('- item\n- item')).toBe(false);
    expect(looksLikeMarkdown('precio 2*3 = 6')).toBe(false);
    expect(looksLikeMarkdown('**ok**')).toBe(true);
    expect(looksLikeMarkdown('## Title\n**x**')).toBe(true);
    expect(looksLikeMarkdown('# install\nnpm i\n# run\nnpm start')).toBe(false);
    expect(looksLikeMarkdown('def __init__(self):')).toBe(false);
    expect(looksLikeMarkdown('#hashtag')).toBe(false);
  });
});

describe('htmlToWa (Google Docs, Word, web pages)', () => {
  it('reads Google Docs: inline styles, the normal-weight wrapper and paragraphs', () => {
    const html =
      '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr"><span style="font-weight:700;">Hours</span><span style="font-weight:400;"> are </span><span style="font-style:italic;font-weight:400;">9 to 6</span></p><br><p dir="ltr"><span style="text-decoration:line-through;font-weight:400;">Sat</span><span style="font-weight:400;"> closed</span></p></b>';
    expect(htmlToWa(html, parser())).toBe('*Hours* are _9 to 6_\n\n~Sat~ closed');
  });

  it('does not add blank lines between Docs paragraphs, and keeps them between web paragraphs', () => {
    const docs = '<b style="font-weight:normal"><p style="margin-top:0pt;margin-bottom:0pt;"><span style="font-weight:700">a</span></p><p style="margin-top:0pt;margin-bottom:0pt;"><span>b</span></p></b>';
    expect(htmlToWa(docs, parser())).toBe('*a*\nb');
    expect(htmlToWa('<p><b>a</b></p><p>b</p>', parser())).toBe('*a*\n\nb');
    expect(htmlToWa('<p><b>a</b> one<br>two</p>', parser())).toBe('*a* one\ntwo');
  });

  it('turns lists, headings, quotes, code and links into WhatsApp format', () => {
    const html =
      '<h2>Steps</h2><ol><li>Open <strong>Settings</strong></li><li>Pick <em>Lines</em><ul><li>nested</li></ul></li></ol><blockquote><p>quoted</p></blockquote><p>Run <code>npm i</code> and read <a href="https://example.com/guide">the guide</a>.</p><pre>a  b\nc</pre>';
    expect(htmlToWa(html, parser())).toBe(['*Steps*', '1. Open *Settings*', '2. Pick _Lines_', '  - nested', '> quoted', '', 'Run `npm i` and read the guide (https://example.com/guide).', '', '```', 'a  b', 'c', '```'].join('\n'));
  });

  it('keeps spaces outside the marks and does not double nested bold', () => {
    expect(htmlToWa('<p>a<b> bold </b>b <strong>x <b>y</b></strong></p>', parser())).toBe('a *bold* b *x y*');
  });

  it('returns null when the HTML has no formatting (only text or links)', () => {
    expect(htmlToWa('<p>just text</p><p><a href="https://x.io">menu</a></p>', parser())).toBeNull();
    expect(htmlToWa('<b style="font-weight:normal"><p><span style="font-weight:400">plain</span></p></b>', parser())).toBeNull();
  });

  it('leaves tables (Sheets, Excel) to the normal paste', () => {
    expect(htmlToWa('<table><tr><th><b>Name</b></th><th>Age</th></tr><tr><td>Ana</td><td>30</td></tr></table>', parser())).toBeNull();
  });

  it('drops scripts, styles and images', () => {
    expect(htmlToWa('<style>b{}</style><script>x()</script><p><b>Hi</b><img src="x.png" alt="pic"></p>', parser())).toBe('*Hi*');
  });
});

describe('pasteAsWa', () => {
  it('prefers the Markdown of the text over the HTML (AI copy buttons put both)', () => {
    expect(pasteAsWa({ text: '**Hi** there', html: '<p><strong>Hi</strong> there</p>' }, parser())).toBe('*Hi* there');
  });

  it('uses the HTML when the text has no Markdown', () => {
    expect(pasteAsWa({ text: 'Hi there', html: '<p><strong>Hi</strong> there</p>' }, parser())).toBe('*Hi* there');
  });

  it('returns null for plain text, unformatted HTML or no parser', () => {
    expect(pasteAsWa({ text: 'hola', html: '' }, parser())).toBeNull();
    expect(pasteAsWa({ text: 'hola', html: '<p>hola</p>' }, parser())).toBeNull();
    expect(pasteAsWa({ text: 'Hi there', html: '<b>Hi</b> there' }, null)).toBeNull();
  });

  it('gives up on huge HTML', () => {
    expect(pasteAsWa({ text: 'x', html: `<b>x</b>${' '.repeat(500_000)}` }, parser())).toBeNull();
  });
});
