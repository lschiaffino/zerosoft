import { describe, expect, it } from 'vitest';
import { escapeLooseText, upgradeToHtml } from '@/lib/docs-richtext';
import { sanitizeBlocks } from '@/lib/docs-sanitize';

/**
 * Al abrir una página, el editor pasa el contenido de cada bloque por upgradeToHtml. Lo guardado ya
 * viene escapado, y volver a escaparlo mostraba "&gt;" donde había un ">" (y lo dejaba guardado así
 * al editar la página). Estas pruebas no usan DOM: cubren el camino del texto sin tags.
 */
describe('Docs: el texto guardado no se vuelve a escapar al abrir la página', () => {
  it('lo ya escapado queda igual', () => {
    expect(upgradeToHtml('a &lt; b')).toBe('a &lt; b');
    expect(upgradeToHtml('R&amp;D y Q&amp;A')).toBe('R&amp;D y Q&amp;A');
    expect(upgradeToHtml('const f = (x) =&gt; x &amp;&amp; x &lt; 10;')).toBe('const f = (x) =&gt; x &amp;&amp; x &lt; 10;');
    expect(upgradeToHtml('comillas &quot;dobles&quot; y &#39;simples&#39; y &#x27;hex&#x27;')).toBe('comillas &quot;dobles&quot; y &#39;simples&#39; y &#x27;hex&#x27;');
    expect(upgradeToHtml('texto sin nada especial')).toBe('texto sin nada especial');
    expect(upgradeToHtml('')).toBe('');
  });

  it('lo crudo de un contenido viejo o de una plantilla se escapa', () => {
    expect(upgradeToHtml('a < b > c')).toBe('a &lt; b &gt; c');
    expect(upgradeToHtml('R&D')).toBe('R&amp;D');
    expect(upgradeToHtml('Tom & Jerry; fin')).toBe('Tom &amp; Jerry; fin');
    expect(upgradeToHtml('if (a && b)')).toBe('if (a &amp;&amp; b)');
    // Mezcla: lo crudo se escapa y la entidad se deja.
    expect(upgradeToHtml('x &lt; y & z > w')).toBe('x &lt; y &amp; z &gt; w');
  });

  it('aplicarlo de nuevo no cambia nada (abrir y guardar muchas veces)', () => {
    for (const text of ['a < b', 'R&D', 'a &lt; b &amp; c', '=&gt;', '&amp;amp;', 'x && y || z', '<div class="a">', '5 > 3 & 2 < 4']) {
      const once = escapeLooseText(text);
      expect(escapeLooseText(once)).toBe(once);
      expect(escapeLooseText(escapeLooseText(once))).toBe(once);
    }
  });

  it('lo que el servidor guarda de un bloque de código o de un párrafo vuelve igual al abrirlo', () => {
    const saved = sanitizeBlocks([
      { id: 'c', type: 'code', content: 'const f = (x) =&gt; x &amp;&amp; x &lt; 10;' },
      { id: 'p', type: 'paragraph', content: 'Precio &lt; 100 &amp; envío &gt; 0' },
    ]);
    for (const b of saved) expect(upgradeToHtml(b.content)).toBe(b.content);
  });
});
