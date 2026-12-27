import { describe, expect, it } from 'vitest';
import { EXPORT_CSS, blocksToHtmlBody } from '@/lib/docs-html-export';
import { sanitizeDocsHtml } from '@/lib/docs-sanitize';
import type { DocsBlock } from '@/lib/docs-types';

const html = (blocks: DocsBlock[]) => blocksToHtmlBody(blocks, { sanitize: sanitizeDocsHtml });

describe('Docs: el export a HTML lleva los colores', () => {
  it('el color de un bloque y el de un tramo de texto salen como data-color', () => {
    const out = html([
      { id: 'a', type: 'paragraph', content: 'Texto rojo', color: 'red' },
      { id: 'b', type: 'heading', level: 2, content: 'Título con fondo', color: 'yellow_bg' },
      { id: 'c', type: 'paragraph', content: 'Una <span data-color="blue">palabra</span> y <span data-color="green_bg">otra</span>' },
      { id: 'd', type: 'bulleted_list_item', content: 'Ítem', color: 'purple' },
      { id: 'e', type: 'paragraph', content: 'Sin color' },
    ]);
    expect(out).toContain('<p><span data-color="red">Texto rojo</span></p>');
    expect(out).toMatch(/<h3 id="[^"]*"><span data-color="yellow_bg">Título con fondo<\/span><\/h3>/);
    expect(out).toContain('<span data-color="blue">palabra</span>');
    expect(out).toContain('<span data-color="green_bg">otra</span>');
    expect(out).toContain('<li><span data-color="purple">Ítem</span></li>');
    expect(out).toContain('<p>Sin color</p>');
  });

  it('un color desconocido no llega al archivo', () => {
    const out = html([
      { id: 'a', type: 'paragraph', content: 'Raro', color: 'x" onmouseover="alert(1)' as DocsBlock['color'] },
      { id: 'b', type: 'paragraph', content: '<span data-color="javascript">hola</span>' },
    ]);
    expect(out).toContain('<p>Raro</p>');
    expect(out).not.toContain('onmouseover');
    expect(out).not.toContain('javascript');
  });

  it('la hoja de estilos del archivo trae los nueve colores de texto y de fondo', () => {
    for (const c of ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red']) {
      expect(EXPORT_CSS).toContain(`[data-color=${c}]{color:#`);
      expect(EXPORT_CSS).toContain(`[data-color=${c}_bg]{background:rgba(`);
    }
  });
});
