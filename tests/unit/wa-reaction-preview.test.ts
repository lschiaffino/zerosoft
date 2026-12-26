/**
 * La última reacción en la fila de la lista, como WhatsApp, en Lines e Inbox (lib/wa-reaction-preview.ts).
 * Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { lastReactionDto, nextLastReaction, parseLastReaction, reactionQuote } from '@/lib/wa-reaction-preview';

const T0 = '2026-01-10T10:00:00.000Z';
const T1 = '2026-01-10T10:05:00.000Z';
const T2 = '2026-01-10T10:10:00.000Z';
const target = { body: 'Is the order ready?', kind: '', fromMe: true };

describe('nextLastReaction', () => {
  it('guarda la reacción nueva con el texto citado, sin el teléfono en lo que se muestra', () => {
    const raw = nextLastReaction(null, { emoji: '👍', by: '15550000001', name: 'Test A', at: T1, target }, T0);
    expect(typeof raw).toBe('string');
    const dto = lastReactionDto(raw as string, T0, true);
    expect(dto).toEqual({ emoji: '👍', me: false, name: 'Test A', quote: 'Is the order ready?', kind: '' });
    expect(JSON.stringify(dto)).not.toContain('15550000001');
  });

  it('la de la cuenta no lleva nombre', () => {
    const raw = nextLastReaction(null, { emoji: '❤️', by: 'me', name: 'ignored', at: T1, target }, T0) as string;
    expect(lastReactionDto(raw, T0, true)).toMatchObject({ me: true, name: '' });
  });

  it('en un 1:1 no hace falta el nombre', () => {
    const raw = nextLastReaction(null, { emoji: '👍', by: '15550000001', name: 'Test A', at: T1, target }, T0) as string;
    expect(lastReactionDto(raw, T0, false)?.name).toBe('');
  });

  it('un mensaje sin texto guarda su tipo', () => {
    const raw = nextLastReaction(null, { emoji: '😂', by: 'me', name: '', at: T1, target: { body: '  ', kind: 'image', fromMe: false } }, T0) as string;
    expect(lastReactionDto(raw, T0, false)).toMatchObject({ quote: '', kind: 'image' });
  });

  it('no pisa nada con una reacción más vieja que el último mensaje o que la guardada', () => {
    expect(nextLastReaction(null, { emoji: '👍', by: 'me', name: '', at: T0, target }, T1)).toBeUndefined();
    const saved = nextLastReaction(null, { emoji: '👍', by: 'me', name: '', at: T2, target }, T0) as string;
    expect(nextLastReaction(saved, { emoji: '😮', by: '15550000002', name: 'Test B', at: T1, target }, T0)).toBeUndefined();
  });

  it('sacar la reacción la saca de la fila solo si es de la misma persona', () => {
    const saved = nextLastReaction(null, { emoji: '👍', by: '15550000001', name: 'Test A', at: T1, target }, T0) as string;
    expect(nextLastReaction(saved, { emoji: '', by: '15550000002', name: '', at: T2, target }, T0)).toBeUndefined();
    expect(nextLastReaction(saved, { emoji: '', by: '15550000001', name: '', at: T2, target }, T0)).toBeNull();
    expect(nextLastReaction(null, { emoji: '', by: 'me', name: '', at: T2, target }, T0)).toBeUndefined();
  });

  it('compara horas con y sin milisegundos', () => {
    const raw = nextLastReaction(null, { emoji: '👍', by: 'me', name: '', at: '2026-01-10T10:05:00Z', target }, T0) as string;
    expect(parseLastReaction(raw)?.at).toBe(T1);
    expect(nextLastReaction(null, { emoji: '👍', by: 'me', name: '', at: 'not a date', target }, T0)).toBeUndefined();
  });
});

describe('lastReactionDto', () => {
  it('un mensaje después de la reacción la tapa', () => {
    const raw = nextLastReaction(null, { emoji: '👍', by: 'me', name: '', at: T1, target }, T0) as string;
    expect(lastReactionDto(raw, T1, false)).not.toBeNull();
    expect(lastReactionDto(raw, T2, false)).toBeNull();
  });

  it('ignora lo guardado que no tiene la forma esperada', () => {
    expect(lastReactionDto(null, T0, false)).toBeNull();
    expect(lastReactionDto('{bad json', T0, false)).toBeNull();
    expect(lastReactionDto(JSON.stringify({ e: '', by: 'me', at: T1 }), T0, false)).toBeNull();
  });
});

describe('reactionQuote', () => {
  it('una línea y corta', () => {
    expect(reactionQuote('a\n\nb   c')).toBe('a b c');
    const long = reactionQuote('x'.repeat(200));
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long.endsWith('…')).toBe(true);
  });
});
