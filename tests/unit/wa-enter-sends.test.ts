import { afterEach, describe, expect, it } from 'vitest';
import { enterSends } from '@/components/groups/wa/keyboard';

/**
 * Enter en el campo del chat (Lines e Inbox): en la computadora manda; en el teléfono (solo dedo, sin mouse ni
 * trackpad) hace un renglón nuevo, como WhatsApp en el celular, y se manda con el botón. ⌘/Ctrl+Enter manda siempre.
 */

const g = globalThis as unknown as { window?: unknown };
const original = g.window;

function device(media: Record<string, boolean>) {
  g.window = { matchMedia: (q: string) => ({ matches: Boolean(media[q]) }) };
}

const key = { metaKey: false, ctrlKey: false };
const PHONE = '(hover: none) and (pointer: coarse)';
const FINE = '(any-pointer: fine)';

afterEach(() => {
  g.window = original;
});

describe('enterSends', () => {
  it('computadora: Enter manda', () => {
    device({ [FINE]: true });
    expect(enterSends(key)).toBe(true);
  });

  it('teléfono: Enter hace un renglón nuevo', () => {
    device({ [PHONE]: true });
    expect(enterSends(key)).toBe(false);
  });

  it('teléfono: ⌘/Ctrl+Enter manda', () => {
    device({ [PHONE]: true });
    expect(enterSends({ metaKey: false, ctrlKey: true })).toBe(true);
    expect(enterSends({ metaKey: true, ctrlKey: false })).toBe(true);
  });

  it('tablet con trackpad (hay un puntero fino): Enter manda', () => {
    device({ [PHONE]: true, [FINE]: true });
    expect(enterSends(key)).toBe(true);
  });

  it('sin matchMedia (servidor): Enter manda', () => {
    g.window = undefined;
    expect(enterSends(key)).toBe(true);
  });
});
