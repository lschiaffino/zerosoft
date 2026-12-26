import { describe, expect, it } from 'vitest';
import { sanitizeBlocks, sanitizeDocsHtml } from '@/lib/docs-sanitize';

describe('Docs: sanitización en el servidor', () => {
  it('conserva el formato permitido', () => {
    expect(sanitizeDocsHtml('<strong>a</strong> <em>b</em> <code>c</code>')).toBe('<strong>a</strong> <em>b</em> <code>c</code>');
    expect(sanitizeDocsHtml('<a href="https://x.com">x</a>')).toBe(
      '<a href="https://x.com" target="_blank" rel="noopener noreferrer">x</a>',
    );
  });

  it('elimina scripts, handlers y javascript:', () => {
    expect(sanitizeDocsHtml('<img src=x onerror=alert(1)>hola')).toBe('hola');
    expect(sanitizeDocsHtml('<script>alert(1)</script>ok')).toBe('ok');
    expect(sanitizeDocsHtml('<a href="javascript:alert(1)">x</a>')).not.toContain('javascript');
    expect(sanitizeDocsHtml('<strong onclick="x()">a</strong>')).toBe('<strong>a</strong>');
  });

  it('el texto plano y lo escapado no cambian', () => {
    expect(sanitizeDocsHtml('texto plano')).toBe('texto plano');
    expect(sanitizeDocsHtml('a &lt;div&gt; b')).toBe('a &lt;div&gt; b');
  });

  it('sanitiza también las celdas de tablas', () => {
    const [b] = sanitizeBlocks([{ id: '1', type: 'table', content: '', rows: [['<svg onload=x()>', 'ok']] }]);
    expect(b.rows).toEqual([['', 'ok']]);
  });
});

describe('Docs: celdas de tablas', () => {
  it('quedan como texto plano, sin escapar & ni duplicarlo al re-guardar', async () => {
    const { sanitizeBlocks } = await import('@/lib/docs-sanitize');
    const block = { id: 'b', type: 'table', content: '', rows: [['R&D', '<b>x</b>']] } as unknown as Parameters<typeof sanitizeBlocks>[0][number];
    const once = sanitizeBlocks([block]);
    const twice = sanitizeBlocks(once);
    expect(twice[0].rows).toEqual([['R&D', 'x']]);
  });
});

describe('Docs: tablas, texto con "<" y anchos de columna', () => {
  const table = (extra: Record<string, unknown>) => ({ id: 't', type: 'table', content: '', ...extra }) as unknown as Parameters<typeof sanitizeBlocks>[0][number];

  it('un "<" suelto en una celda es texto y no corta lo que sigue', () => {
    const [b] = sanitizeBlocks([table({ rows: [['a < b', 'x <3 y', '1 <2> 3', 'if (a<b) c', 'p<0.05 and q<=1']] })]);
    expect(b.rows).toEqual([['a < b', 'x <3 y', '1 <2> 3', 'if (a<b) c', 'p<0.05 and q<=1']]);
  });

  it('lo que tiene forma de etiqueta se sigue sacando, cerrada o abierta al final', () => {
    const [b] = sanitizeBlocks([
      table({ rows: [['<b>x</b>', 'a<img src=x onerror=alert(1)', '<!-- c -->d', '</script>e', '<?php x ?>f', 'g<script', 'h<!--']] }),
    ]);
    expect(b.rows).toEqual([['x', 'a', 'd', 'e', 'f', 'g', 'h']]);
  });

  it('sacar una etiqueta no arma otra', () => {
    const [b] = sanitizeBlocks([table({ rows: [['<<b>script>alert(1)<</b>/script>', '<scr<b>ipt>x', '<<<<<<<<<<i>i>i>i>i>i>i>i>i>i>img src=x>']] })]);
    for (const cell of b.rows![0]) expect(cell).not.toMatch(/<\/?[a-zA-Z]/);
  });

  it('los anchos quedan uno por columna y dentro de los topes; fuera de una tabla se descartan', () => {
    const [b] = sanitizeBlocks([table({ rows: [['a', 'b', 'c']], col_widths: [200, 0, 99999, 300] })]);
    expect(b.col_widths).toEqual([200, 0, 800]);
    const [none] = sanitizeBlocks([table({ rows: [['a', 'b']], col_widths: [0, 0] })]);
    expect(none.col_widths).toBeUndefined();
    const [para] = sanitizeBlocks([{ id: 'p', type: 'paragraph', content: 'x', col_widths: [200] }]);
    expect(para.col_widths).toBeUndefined();
  });
});
