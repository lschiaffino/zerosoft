import { describe, expect, it } from 'vitest';
import {
  blockRuleFor,
  inlineRuleFor,
  looksLikeMarkdown,
  nodesToMarkdown,
  renderEditorHtml,
  type RtNode,
} from '@/lib/track-richtext';
import { markdownToEmailHtml, emailMarkdownToText } from '@/lib/crm-email';
import { noteMarkdownToText, sanitizeNoteMarkdown } from '@/lib/crm-note-format';
import { renderTrackMarkdown, scanTextStyle, stripTextStyle, textStyleMark } from '@/lib/track-markdown';

// HTML mínimo → árbol RtNode (lo justo para el HTML del editor y pegados simples).
const VOID = new Set(['br', 'img', 'hr', 'input', 'meta', 'link']);
function decode(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}
function el(tag: string, attrs: Record<string, string>): RtNode & { childNodes: RtNode[] } {
  const node = {
    nodeType: 1,
    nodeName: tag.toUpperCase(),
    childNodes: [] as RtNode[],
    get textContent(): string {
      return this.childNodes.map((c: RtNode) => c.textContent ?? '').join('');
    },
    getAttribute: (k: string) => (k in attrs ? attrs[k] : null),
  };
  return node;
}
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

describe('vista de diagramas Mermaid en el editor', () => {
  it('lo marcado con data-rt-skip (la vista del diagrama) no se guarda', () => {
    const html = `${renderEditorHtml('```mermaid\ngraph TD; A-->B\n```\n\nDespués')}`.replace(
      '</pre>',
      '</pre><div class="rt-mermaid-preview" contenteditable="false" data-rt-skip=""><img src="data:image/svg+xml,x" alt="Diagram"></div>',
    );
    expect(nodesToMarkdown(parse(html))).toBe('```mermaid\ngraph TD; A-->B\n```\n\nDespués');
    expect(roundTrip('```mermaid\ngraph TD; A-->B\n```')).toBe('```mermaid\ngraph TD; A-->B\n```');
    // Solo la vista del editor: un data-rt-skip pegado en otra cosa no esconde texto.
    expect(nodesToMarkdown(parse('<p data-rt-skip="">visible</p>'))).toBe('visible');
  });

  it('la vista del diagrama (con su aviso de error) tampoco se guarda dentro de una lista, un toggle o un callout', () => {
    const preview =
      '<div class="rt-mermaid-preview" contenteditable="false" data-rt-skip=""><p class="zs-mermaid-error">This diagram could not be drawn.</p></div>';
    const withPreview = (md: string) => nodesToMarkdown(parse(renderEditorHtml(md).split('</pre>').join(`</pre>${preview}`)));
    for (const md of [
      '- item\n\n  ```mermaid\n  graph TD; A--\n  ```',
      '> cita\n>\n> ```mermaid\n> graph TD; A-->B\n> ```',
      '```mermaid\ngraph TD; A-->B\n```',
    ]) {
      const out = withPreview(md);
      expect(out).not.toContain('could not be drawn');
      expect(out).toBe(roundTrip(md));
    }
    // En un toggle y en un callout, armados a mano como los deja el editor.
    const code = renderEditorHtml('```mermaid\ngraph TD; A-->B\n```');
    for (const html of [
      `<details><summary>Más</summary>${code}${preview}</details>`,
      `<div data-callout="note"><div>${code}${preview}</div></div>`,
      `<ul><li><p>item</p>${code}${preview}</li></ul>`,
    ]) {
      const out = nodesToMarkdown(parse(html));
      expect(out).toContain('graph TD; A-->B');
      expect(out).not.toContain('could not be drawn');
    }
  });
});

describe('track-richtext: markdown ↔ editor', () => {
  it('conserva el markdown de siempre al pasar por el editor', () => {
    const cases = [
      '# Título\n\nUn párrafo con **negrita**, *itálica*, ~~tachado~~ y `código`.',
      '## Pasos\n\n1. Abrir /pricing\n2. Tocar Comprar',
      '- uno\n- dos\n  - anidado',
      '- [ ] pendiente\n- [x] hecho',
      '> una cita\n> de dos líneas',
      '```ts\nconst a = 1;\nconst b = `x`;\n```',
      'Ver ZER-12 y avisar a @ana@example.com',
      '[docs](https://example.com/a) y https://example.com',
      '![captura](/uploads/a.png)',
      '---',
      '| a | b |\n| --- | --- |\n| 1 | 2 |',
      'línea uno\nlínea dos',
    ];
    for (const md of cases) expect(roundTrip(md)).toBe(md);
  });

  it('las tareas son li[data-task] (sin input) y se tildan por atributo', () => {
    const html = renderEditorHtml('- [ ] a\n- [x] b');
    expect(html).toContain('data-task="1" data-checked="false"');
    expect(html).toContain('data-checked="true"');
    expect(html).not.toContain('<input');
    expect(nodesToMarkdown(parse(html.replace('data-checked="false"', 'data-checked="true"')))).toBe('- [x] a\n- [x] b');
  });

  it('referencias y menciones quedan como chips con su texto original', () => {
    const html = renderEditorHtml('ZER-12 @ana@example.com');
    expect(html).toContain('contenteditable="false" data-md="ZER-12"');
    expect(html).toContain('data-md="@ana@example.com"');
  });

  it('sigue siendo seguro: HTML crudo escapado y hrefs peligrosos fuera', () => {
    const html = renderEditorHtml('<img src=x onerror=alert(1)> [x](javascript:alert(1))');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('javascript:');
  });

  it('escapa en el texto lo que markdown leería como formato', () => {
    const md = nodesToMarkdown(parse('<p>2 * 3 = 6 y snake_case y _raro_</p><p># no es título</p><p>1. no es lista</p>'));
    expect(md).toBe('2 \\* 3 = 6 y snake_case y \\_raro\\_\n\n\\# no es título\n\n1\\. no es lista');
  });

  it('HTML pegado (Google Docs, otra web) pasa a markdown limpio', () => {
    const md = nodesToMarkdown(
      parse('<meta charset="utf-8"><div><b>Hola</b> <span style="x">mundo</span></div><ul><li>a</li><li>b</li></ul><script>x</script><h2>Fin</h2>'),
    );
    expect(md).toBe('**Hola** mundo\n\n- a\n- b\n\n## Fin');
  });

  it('párrafos y saltos del contenteditable (div, br, nbsp, vacíos)', () => {
    expect(nodesToMarkdown(parse('<p>uno<br>dos</p><p><br></p><div>tres&nbsp;cuatro</div>'))).toBe('uno\ndos\n\ntres cuatro');
    expect(nodesToMarkdown(parse('<p><br></p>'))).toBe('');
    expect(nodesToMarkdown(parse('suelto <strong> negrita </strong>fin'))).toBe('suelto **negrita** fin');
  });

  it('reglas de escritura como Linear', () => {
    expect(blockRuleFor('# ')).toEqual({ kind: 'heading', level: 1 });
    expect(blockRuleFor('### ')).toEqual({ kind: 'heading', level: 3 });
    expect(blockRuleFor('- ')).toEqual({ kind: 'bullet' });
    expect(blockRuleFor('1. ')).toEqual({ kind: 'numbered' });
    expect(blockRuleFor('[] ')).toEqual({ kind: 'todo', checked: false });
    expect(blockRuleFor('[x] ')).toEqual({ kind: 'todo', checked: true });
    expect(blockRuleFor('> ')).toEqual({ kind: 'quote' });
    expect(blockRuleFor('```ts')).toEqual({ kind: 'code', lang: 'ts' });
    expect(blockRuleFor('hola ')).toBeNull();
    expect(inlineRuleFor('es **muy**')).toEqual({ tag: 'strong', start: 3, text: 'muy' });
    expect(inlineRuleFor('es *muy*')).toEqual({ tag: 'em', start: 3, text: 'muy' });
    expect(inlineRuleFor('es _muy_')).toEqual({ tag: 'em', start: 3, text: 'muy' });
    expect(inlineRuleFor('usá `npm i`')).toEqual({ tag: 'code', start: 4, text: 'npm i' });
    expect(inlineRuleFor('~~no~~')).toEqual({ tag: 's', start: 0, text: 'no' });
    expect(inlineRuleFor('snake_case_')).toBeNull();
    expect(inlineRuleFor('2 * 3 *')).toBeNull();
    expect(looksLikeMarkdown('# hola')).toBe(true);
    expect(looksLikeMarkdown('hola che')).toBe(false);
  });
});

/** El DOM del editor para un HTML dado → markdown. */
const toMd = (html: string) => nodesToMarkdown(parse(html));

/** Color y tamaño de un tramo de texto: [texto]{color=red size=large}, con una lista corta de valores. */
describe('color y tamaño de texto en el markdown', () => {
  it('la marca: solo los valores de la lista, color antes que tamaño', () => {
    expect(scanTextStyle('[Hi]{color=red} there')).toEqual({ raw: '[Hi]{color=red}', text: 'Hi', color: 'red', size: null });
    expect(scanTextStyle('[Hi]{size=large}')).toMatchObject({ color: null, size: 'large' });
    expect(scanTextStyle('[Hi]{color=blue size=small}')).toMatchObject({ color: 'blue', size: 'small' });
    for (const bad of ['[Hi]{}', '[Hi]{color=#ff0000}', '[Hi]{color=red;background:url(x)}', '[Hi]{size=40px}', '[Hi]{style=x}', '[Hi]{size=large color=red}', '[]{color=red}', '[a\nb]{color=red}']) {
      expect(scanTextStyle(bad), bad).toBeNull();
    }
    expect(textStyleMark('Hi', 'red', 'large')).toBe('[Hi]{color=red size=large}');
    expect(textStyleMark('Hi', 'pink', '40px')).toBe('Hi');
    expect(textStyleMark('Hi', null, 'small')).toBe('[Hi]{size=small}');
  });

  it('la lectura la muestra con clases (nunca un estilo libre) y con el formato de adentro', () => {
    const html = renderTrackMarkdown('Total: [**$1,200** due]{color=red size=large} today');
    expect(html).toContain('<span class="md-color-red md-size-large" data-color="red" data-size="large"><strong>$1,200</strong> due</span>');
    expect(html).not.toContain('style=');
    // Un link adentro de un tramo con color.
    expect(renderTrackMarkdown('[see [the plan](https://example.com/p)]{color=blue}')).toContain('<span class="md-color-blue" data-color="blue">see <a href="https://example.com/p"');
    // Lo que no es de la lista queda como texto, sin ejecutar nada.
    const bad = renderTrackMarkdown('[x]{color=red" onmouseover="alert(1)}');
    expect(bad).not.toContain('<span');
    expect(bad).not.toContain('onmouseover="alert');
    expect(renderTrackMarkdown('[x]{color=#f00}')).not.toContain('<span');
    // Un link común y un texto entre corchetes siguen igual.
    expect(renderTrackMarkdown('[a](https://example.com) and [b] {c}')).not.toContain('md-color');
  });

  it('el editor lo abre y lo vuelve a guardar igual', () => {
    for (const md of ['[Hi]{color=red}', 'A [big **bold**]{size=large} word', '[Both]{color=green size=small}', 'x [see [the plan](https://example.com/p)]{color=blue} y']) {
      expect(toMd(renderEditorHtml(md)), md).toBe(md);
    }
  });

  it('del DOM del editor: los espacios quedan afuera, un salto parte la marca, uno adentro de otro sale en tramos', () => {
    expect(toMd('<p>a<span data-color="red" class="md-color-red"> red </span>b</p>')).toBe('a [red]{color=red} b');
    expect(toMd('<p><span data-color="red">one<br>two</span></p>')).toBe('[one]{color=red}\n[two]{color=red}');
    expect(toMd('<p><span data-color="red">a <span data-color="blue">b</span> c</span></p>')).toBe('[a]{color=red} [b]{color=blue} [c]{color=red}');
    expect(toMd('<p><span data-color="red">a <span data-size="large">b</span></span></p>')).toBe('[a]{color=red} [b]{color=red size=large}');
    // Un valor que no es de la lista no deja marca.
    expect(toMd('<p><span data-color="#f00">a</span> <span data-size="99px">b</span></p>')).toBe('a b');
    // Un corchete escrito a mano dentro de un tramo con color vuelve igual.
    const md = toMd('<p><span data-color="red">a [b] c</span></p>');
    expect(md).toBe('[a \\[b] c]{color=red}');
    expect(toMd(renderEditorHtml(md))).toBe(md);
    // Y lo que alguien tipea con forma de marca no se vuelve color.
    expect(toMd('<p>[x]{color=red}</p>')).toBe('\\[x]{color=red}');
    expect(renderTrackMarkdown('\\[x]{color=red}')).not.toContain('<span');
  });

  it('el texto plano no muestra la marca; sanear la nota no la rompe', () => {
    expect(noteMarkdownToText('Total: [**$1,200** due]{color=red size=large} today')).toBe('Total: $1,200 due today');
    expect(noteMarkdownToText('[a]{color=red}[b]{size=small}')).toBe('ab');
    expect(emailMarkdownToText('[see [the plan](https://example.com/p)]{color=blue}')).toBe('see the plan (https://example.com/p)');
    expect(noteMarkdownToText('[x]{color=#f00}')).toBe('[x]{color=#f00}');
    expect(stripTextStyle('[a]{color=red} [b]{nope}')).toBe('a [b]{nope}');
    expect(sanitizeNoteMarkdown('[Hi]{color=red} <b>x</b>')).toBe('[Hi]{color=red} x');
  });

  it('en el email sale con estilos en línea de valores fijos', () => {
    const html = markdownToEmailHtml('Total: [**$1,200**]{color=red size=large} and [note]{size=small}', { tracking: false });
    expect(html).toContain('<span style="color:#c62828;font-size:18px"><strong>$1,200</strong></span>');
    expect(html).toContain('<span style="font-size:12px">note</span>');
    expect(html).not.toContain('md-color');
    expect(html).not.toContain('data-color');
    // Una mención sigue saliendo como texto, sin atributos de la app.
    const mention = markdownToEmailHtml('Hi @ana@example.com', { tracking: false });
    expect(mention).toContain('@ana@example.com');
    expect(mention).not.toContain('data-mention');
    expect(mention).not.toContain('class=');
  });
});
