/**
 * Board: lo pegado como elementos de Excalidraw entra sin iframes, embebidos ni links que no sean http(s).
 */
import { describe, expect, it } from 'vitest';
import { cleanLibraryJson, isSafeElementLink, sanitizeLibraryItems, sanitizePastedElements } from '@/lib/board-paste';

describe('Board: elementos pegados', () => {
  it('saca iframes y embebidos, y los links que no son http(s)', () => {
    const pasted = [
      { id: 'r', type: 'rectangle', link: 'https://example.com/doc' },
      { id: 'e', type: 'embeddable', link: 'https://www.youtube.com/watch?v=x' },
      { id: 'i', type: 'iframe', customData: { generationData: { status: 'done', html: '<script>1</script>' } } },
      { id: 't', type: 'text', text: 'hola', link: 'javascript:alert(1)' },
      { id: 'd', type: 'diamond', link: 'data:text/html,<b>x</b>' },
      { id: 'a', type: 'arrow', link: null },
      { id: 'f', type: 'frame', link: ' HTTP://Example.com ' },
      null,
    ];
    const out = sanitizePastedElements(pasted as unknown[]) as unknown as Array<{ id: string; link?: string | null }>;
    expect(out.map((e) => e.id)).toEqual(['r', 't', 'd', 'a', 'f']);
    expect(out.find((e) => e.id === 'r')?.link).toBe('https://example.com/doc');
    expect(out.find((e) => e.id === 't')?.link).toBeNull();
    expect(out.find((e) => e.id === 'd')?.link).toBeNull();
    expect(out.find((e) => e.id === 'a')?.link).toBeNull();
    expect(out.find((e) => e.id === 'f')?.link).toBe(' HTTP://Example.com ');
  });

  it('sin nada que cambiar devuelve lo mismo', () => {
    const pasted = [{ id: 'r', type: 'rectangle' }, { id: 's', type: 'text', link: 'https://zerosoft.ai' }];
    expect(sanitizePastedElements(pasted)).toBe(pasted);
  });

  it('links válidos: solo http y https', () => {
    expect(isSafeElementLink('https://a.example/x')).toBe(true);
    expect(isSafeElementLink('http://a.example')).toBe(true);
    // La tarjeta de un archivo de la pizarra (link relativo propio) se pega con su link.
    expect(isSafeElementLink('/api/boards/b1/files/f_abc')).toBe(true);
    expect(isSafeElementLink('/api/boards/b1/files/f_abc/../../x')).toBe(false);
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///etc/passwd', '//evil.example', '/relative', 'https://a b', '', 42, null]) {
      expect(isSafeElementLink(bad), String(bad)).toBe(false);
    }
  });
});

describe('Board: biblioteca de formas (lo que entra soltado, del catálogo o de un archivo)', () => {
  const rect = { id: 'r', type: 'rectangle', link: 'https://example.com' };
  const embed = { id: 'e', type: 'embeddable', link: 'https://www.youtube.com/watch?v=x' };
  const frame = { id: 'i', type: 'iframe' };
  const bad = { id: 'd', type: 'diamond', link: 'javascript:alert(1)' };

  it('filtra los elementos de cada ítem y saca los que quedan vacíos', () => {
    const items = [
      { id: 'ok', status: 'published', elements: [rect], created: 1 },
      { id: 'mixed', status: 'unpublished', elements: [rect, embed, bad], created: 2 },
      { id: 'only-embeds', status: 'unpublished', elements: [embed, frame], created: 3 },
    ];
    const out = sanitizeLibraryItems(items) as typeof items;
    expect(out.map((i) => i.id)).toEqual(['ok', 'mixed']);
    expect(out[0]).toBe(items[0]);
    expect(out[1].elements.map((e) => e.id)).toEqual(['r', 'd']);
    expect((out[1].elements[1] as { link?: string | null }).link).toBeNull();
    expect(out[1]).toMatchObject({ status: 'unpublished', created: 2 });
  });

  it('sin nada que cambiar devuelve lo mismo', () => {
    const items = [{ id: 'ok', elements: [rect] }];
    expect(sanitizeLibraryItems(items)).toBe(items);
  });

  it('un ítem que es la lista de elementos (formato viejo) también se filtra; uno que no es ninguna forma se saca', () => {
    const items = [[rect, embed], [frame], { id: 'obj', elements: [bad] }, { id: 'nope' }, null, 'x'] as unknown[];
    const out = sanitizeLibraryItems(items) as unknown[];
    expect(out).toHaveLength(2);
    expect((out[0] as Array<{ id: string }>).map((e) => e.id)).toEqual(['r']);
    expect((out[1] as { elements: Array<{ link: string | null }> }).elements[0].link).toBeNull();
  });

  it('las formas arrastradas (JSON nuevo y viejo) salen filtradas; lo ilegible no inserta nada', () => {
    const v2 = JSON.stringify({ type: 'excalidrawlib', version: 2, libraryItems: [{ id: 'x', elements: [rect, frame] }, { id: 'y', elements: [embed] }] });
    expect(JSON.parse(cleanLibraryJson(v2))).toEqual({ type: 'excalidrawlib', version: 2, libraryItems: [{ id: 'x', elements: [rect] }] });
    const v1 = JSON.stringify({ type: 'excalidrawlib', version: 1, library: [[rect, bad], [embed]] });
    expect(JSON.parse(cleanLibraryJson(v1))).toEqual({ type: 'excalidrawlib', version: 1, library: [[rect, { ...bad, link: null }]] });
    const same = JSON.stringify({ type: 'excalidrawlib', version: 2, libraryItems: [{ id: 'x', elements: [rect] }] });
    expect(cleanLibraryJson(same)).toBe(same);
    // Las dos formas de ítem en los dos campos (Excalidraw las acepta todas).
    const mixedV2 = JSON.stringify({ type: 'excalidrawlib', version: 2, libraryItems: [[rect, embed], [frame]] });
    expect(JSON.parse(cleanLibraryJson(mixedV2))).toEqual({ type: 'excalidrawlib', version: 2, libraryItems: [[rect]] });
    const mixedV1 = JSON.stringify({ type: 'excalidrawlib', version: 1, library: [{ id: 'o', elements: [embed, rect] }, { id: 'p', elements: [frame] }] });
    expect(JSON.parse(cleanLibraryJson(mixedV1))).toEqual({ type: 'excalidrawlib', version: 1, library: [{ id: 'o', elements: [rect] }] });
    expect(cleanLibraryJson('{nope')).toBe('');
    expect(cleanLibraryJson('[]')).toBe('');
    expect(cleanLibraryJson('null')).toBe('');
  });
});
