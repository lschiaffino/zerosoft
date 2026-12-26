import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('styles/groups-wa.css', 'utf8');

// Buscar en el chat (Lines e Inbox): con lugar va al costado y la conversación se angosta, como WhatsApp Web.
describe('buscar en el chat al costado', () => {
  it('la conversación es un contenedor y, con lugar, deja el ancho del panel', () => {
    expect(css).toMatch(/\.wa-thread \{ container: wa-thread \/ inline-size; \}/);
    const block = css.match(/@container wa-thread \(min-width: (\d+)px\) \{([\s\S]*?)\n\}/);
    expect(block).not.toBeNull();
    const [, min, body] = block!;
    const panel = Number(body.match(/\.wa-thread > \.wa-chat-search \{[^}]*width: (\d+)px/)?.[1]);
    // La clase la pone el chat al abrir la búsqueda (sin :has(): tests/unit/css-has-rules.test.ts).
    const gap = Number(body.match(/\.wa-thread\.has-search > :not\(\.wa-chat-search, \.wa-head\) \{ margin-right: (\d+)px/)?.[1]);
    expect(panel).toBeGreaterThan(0);
    expect(gap).toBe(panel);
    // La conversación nunca queda con menos de 420px al lado del panel.
    expect(Number(min) - panel).toBeGreaterThanOrEqual(420);
  });

  it('Lines e Inbox ponen la clase has-search cuando la búsqueda está abierta', () => {
    for (const file of ['components/groups/ChatThread.tsx', 'components/inbox/wa/WaConversation.tsx']) {
      expect(readFileSync(file, 'utf8'), file).toMatch(/wa-thread[^`]*\$\{searchOpen \? ' has-search' : ''\}/);
    }
  });

  it('en el teléfono sigue tapando el chat', () => {
    expect(css).toMatch(/@media \(max-width: 720px\) \{\s*\.wa-chat-search \{ top: 0; z-index: 80; width: 100%;/);
  });
});

// Remitente en grupos: con poco ancho se achica el teléfono antes que el nombre (antes quedaba una letra).
describe('nombre y teléfono del remitente', () => {
  it('el teléfono cede primero', () => {
    // La regla que reparte el ancho (hay otras con el mismo selector para el color y el tamaño).
    const rule = (sel: string) => [...css.matchAll(new RegExp(`${sel} \\{([^}]*)\\}`, 'g'))].map((m) => m[1]).find((r) => /flex:/.test(r)) ?? '';
    const name = rule('\\.gr-inbox \\.gr-msg-author \\.wa-author-name');
    const phone = rule('\\.gr-inbox \\.gr-msg-author \\.wa-phone');
    const shrink = (rule: string) => Number(rule.match(/flex:\s*\d+\s+(\d+)/)?.[1]);
    expect(shrink(phone)).toBeGreaterThan(shrink(name) * 100);
    expect(phone).toMatch(/min-width:\s*0/);
    expect(phone).toMatch(/text-overflow:\s*ellipsis/);
  });
});
