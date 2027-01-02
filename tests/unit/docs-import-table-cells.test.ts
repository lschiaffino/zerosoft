import { describe, expect, it } from 'vitest';
import { markdownToBlocks } from '@/lib/docs-import';
import { sanitizeDocsHtml } from '@/lib/docs-sanitize';
import { blocksToMarkdown } from '@/lib/docs-markdown';
import { htmlCellToText, textRows } from '@/lib/docs-table-cells';
import { docsBlockSchema } from '@/lib/docs-schema';

const md = [
  '| Name | Notes |',
  '| --- | --- |',
  '| **Ana** | a \\| b & c < d |',
  '| [Site](https://x.com) | `x_y` |',
].join('\n');

const table = () => markdownToBlocks(md, { sanitize: sanitizeDocsHtml, newId: () => 't' })[0];

describe('Docs: una tabla de Markdown importada o pegada conserva el formato de las celdas', () => {
  it('negrita, links y código salen con formato, no con asteriscos', () => {
    const b = table();
    expect(b.type).toBe('table');
    expect(b.cells).toBe('html');
    expect(b.header_row).toBe(true);
    expect(b.rows).toEqual([
      ['Name', 'Notes'],
      ['<strong>Ana</strong>', 'a | b &amp; c &lt; d'],
      ['<a href="https://x.com" target="_blank" rel="noopener noreferrer">Site</a>', '<code>x_y</code>'],
    ]);
  });

  it('el texto de las celdas (buscar, comparar versiones) es el que se ve', () => {
    expect(textRows(table())).toEqual([
      ['Name', 'Notes'],
      ['Ana', 'a | b & c < d'],
      ['Site', 'x_y'],
    ]);
  });

  it('el bloque es válido y vuelve al mismo Markdown al exportar', () => {
    const b = table();
    expect(docsBlockSchema.safeParse(b).success).toBe(true);
    const out = blocksToMarkdown([b]);
    expect(out).toContain('| **Ana** | a \\| b & c < d |');
    expect(out).toContain('[Site](https://x.com)');
    expect(htmlCellToText(b.rows![1][0])).toBe('Ana');
  });

  it('un script en una celda no pasa', () => {
    const [b] = markdownToBlocks('| A |\n| - |\n| <img src=x onerror=alert(1)> <script>x</script> |', { sanitize: sanitizeDocsHtml, newId: () => 't' });
    expect(JSON.stringify(b.rows)).not.toMatch(/onerror|<script/i);
  });
});
