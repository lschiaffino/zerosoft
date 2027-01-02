import { describe, expect, it } from 'vitest';
import { inlineRuleFor, nodesToMarkdown, renderEditorHtml, type RtNode } from '@/lib/track-richtext';
import { renderTrackMarkdown } from '@/lib/track-markdown';
import { markdownToEmailHtml } from '@/lib/crm-email';
import { noteMarkdownToText } from '@/lib/crm-note-format';

/**
 * Subrayado en el editor compartido (notas del CRM, Track, emails): `++texto++` ida y vuelta entre markdown y el
 * HTML del editor, en la lectura, el email y el texto plano. Y lo que ya había (C++, i++, tachado, colapsables) no cambia.
 */

// HTML mínimo → árbol RtNode (el mismo parser chico que tests/unit/track-richtext.test.ts).
const VOID = new Set(['br', 'img', 'hr', 'input']);
function el(tag: string, attrs: Record<string, string>): RtNode & { childNodes: RtNode[] } {
  return {
    nodeType: 1,
    nodeName: tag.toUpperCase(),
    childNodes: [] as RtNode[],
    get textContent(): string {
      return this.childNodes.map((c: RtNode) => c.textContent ?? '').join('');
    },
    getAttribute: (k: string) => (k in attrs ? attrs[k] : null),
  };
}
const decode = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
function parse(html: string): RtNode {
  const root = el('div', {});
  const stack = [root];
  const re = /<\/?([a-zA-Z0-9]+)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*\/?>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1];
    if (m[3] !== undefined) {
      top.childNodes.push({ nodeType: 3, nodeName: '#text', childNodes: [], textContent: decode(m[3]) });
      continue;
    }
    const tag = m[1].toLowerCase();
    if (m[0].startsWith('</')) {
      const i = stack.map((n) => n.nodeName).lastIndexOf(tag.toUpperCase());
      if (i > 0) stack.length = i;
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of m[2].matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) attrs[a[1]] = decode(a[2] ?? '');
    const node = el(tag, attrs);
    top.childNodes.push(node);
    if (!VOID.has(tag) && !m[0].endsWith('/>')) stack.push(node);
  }
  return root;
}
const roundTrip = (md: string) => nodesToMarkdown(parse(renderEditorHtml(md)));
/** Lo que guarda el editor después de tocar el botón de subrayado (execCommand('underline') deja un <u>). */
const fromEditor = (html: string) => nodesToMarkdown(parse(html));

describe('subrayado: markdown ↔ HTML del editor', () => {
  it('el <u> del editor se guarda como ++texto++ y vuelve como <u>', () => {
    expect(fromEditor('<p>Call <u>before Friday</u> please</p>')).toBe('Call ++before Friday++ please');
    expect(renderEditorHtml('Call ++before Friday++ please')).toBe('<p>Call <u>before Friday</u> please</p>');
    expect(roundTrip('Call ++before Friday++ please')).toBe('Call ++before Friday++ please');
  });

  it('sobrevive combinado con negrita, cursiva, links, color, listas y citas', () => {
    const cases = [
      '**++both++**',
      '++**both**++',
      '*++tilted++*',
      '++[the doc](https://example.com/doc)++',
      '[++linked++](https://example.com/doc)',
      '[++red++]{color=red}',
      '- ++first++\n- second',
      '1. ++one++\n2. two',
      '> ++quoted++',
      '- [ ] ++task++',
      '# ++Heading++',
      '+++ ++Title++\nbody\n+++',
      '++a++ and ++b++',
      '++under++line',
    ];
    for (const md of cases) expect(roundTrip(md), md).toBe(md);
  });

  it('el <ins> pegado también cuenta como subrayado; uno vacío no deja marcas', () => {
    expect(fromEditor('<p><ins>added</ins></p>')).toBe('++added++');
    expect(fromEditor('<p>a<u> </u>b</p>')).toBe('a b');
    expect(fromEditor('<p><u> padded </u></p>')).toBe('++padded++');
  });

  it('un + en la punta del subrayado se escapa y no se vuelve colapsable ni otra marca', () => {
    const md = fromEditor('<p><u>+1 vote</u></p>');
    expect(md).toBe('++\\+1 vote++');
    expect(renderEditorHtml(md)).toBe('<p><u>+1 vote</u></p>');
    expect(fromEditor('<p><u>C++</u></p>')).toBe('++C+\\+++');
    expect(renderEditorHtml('++C+\\+++')).toBe('<p><u>C++</u></p>');
  });

  it('un ++ escrito como texto que se leería como marca queda escapado, y vuelve igual', () => {
    const md = fromEditor('<p>literal ++plus++ signs</p>');
    expect(md).toBe('literal \\+\\+plus++ signs');
    expect(renderEditorHtml(md)).toBe('<p>literal ++plus++ signs</p>');
    expect(renderTrackMarkdown(md)).not.toContain('<u>');
  });

  it('el atajo ++texto++ al escribir subraya, pero no en C++ ni en i++', () => {
    expect(inlineRuleFor('say ++hi++')).toEqual({ tag: 'u', start: 4, text: 'hi' });
    expect(inlineRuleFor('++hi++')).toEqual({ tag: 'u', start: 0, text: 'hi' });
    expect(inlineRuleFor('C++ and C++')).toBeNull();
    expect(inlineRuleFor('a++b++')).toBeNull();
    expect(inlineRuleFor('++ spaced ++')).toBeNull();
    // Los de antes siguen igual.
    expect(inlineRuleFor('~~gone~~')).toEqual({ tag: 's', start: 0, text: 'gone' });
    expect(inlineRuleFor('**bold**')).toEqual({ tag: 'strong', start: 0, text: 'bold' });
  });
});

describe('subrayado en la lectura, el email y el texto plano', () => {
  it('la lectura (notas, Track) lo muestra como <u>', () => {
    expect(renderTrackMarkdown('Call ++before Friday++')).toBe('<p>Call <u>before Friday</u></p>');
    expect(renderTrackMarkdown('**++x++**')).toBe('<p><strong><u>x</u></strong></p>');
  });

  it('el email lo conserva como <u>', () => {
    expect(markdownToEmailHtml('Call ++before Friday++', { base: 'https://zerosoft.test' })).toContain('<u>before Friday</u>');
  });

  it('el texto plano (avisos, vista previa del timeline) saca las marcas y deja C++', () => {
    expect(noteMarkdownToText('Call ++before Friday++, in C++')).toBe('Call before Friday, in C++');
    expect(noteMarkdownToText('literal \\+\\+plus++ signs')).toBe('literal ++plus++ signs');
  });
});

describe('lo que ya había no cambia', () => {
  it('C++, i++, a++b++ y sumas quedan como texto en la lectura y en el editor', () => {
    const plain = ['C++ and C++ are fine', 'i++ + j++', 'a++b++', 'x ++ y', 'C++/C++', '1 + 2 ++ 3'];
    for (const md of plain) {
      expect(renderTrackMarkdown(md), md).not.toContain('<u>');
      expect(renderEditorHtml(md), md).not.toContain('<u>');
      expect(roundTrip(md), md).toBe(md);
    }
  });

  it('tachado, negrita, cursiva, código, colapsables y listas con + siguen saliendo igual', () => {
    const cases: Array<[string, string]> = [
      ['~~gone~~', '<p><del>gone</del></p>'],
      ['**bold** and *it*', '<p><strong>bold</strong> and <em>it</em></p>'],
      ['`++code++`', '<p><code>++code++</code></p>'],
    ];
    for (const [md, html] of cases) expect(renderTrackMarkdown(md), md).toBe(html);
    expect(renderTrackMarkdown('+++ Title\nbody\n+++')).toContain('<details class="track-toggle">');
    expect(renderTrackMarkdown('+ one\n+ two')).toContain('<li>one</li>');
    for (const md of ['~~gone~~', '**bold** and *it*', '`++code++`', '+++ Title\nbody\n+++', '- one\n- two']) expect(roundTrip(md), md).toBe(md);
  });
});
