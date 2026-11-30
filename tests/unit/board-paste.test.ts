/**
 * Board: lo pegado como elementos de Excalidraw entra sin iframes, embebidos ni links que no sean http(s).
 */
import { describe, expect, it } from 'vitest';
import { isSafeElementLink, sanitizePastedElements } from '@/lib/board-paste';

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
