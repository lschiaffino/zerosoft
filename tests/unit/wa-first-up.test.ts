import { describe, expect, it } from 'vitest';
import { FIRST_UP_MAX, asksQuestion, firstUpReasons, firstUpScore, rankFirstUp, type FirstUpCandidate } from '@/lib/wa-first-up';

const NOW = Date.parse('2026-12-24T15:00:00Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const c = (id: string, hours: number | null, extra: Partial<FirstUpCandidate> = {}): FirstUpCandidate => ({ id, waitingSince: hours === null ? null : hoursAgo(hours), ...extra });
const ids = (list: FirstUpCandidate[]) => list.map((x) => x.id);

describe('Lo primero (lib/wa-first-up.ts)', () => {
  it('muestra tres', () => {
    expect(FIRST_UP_MAX).toBe(3);
  });

  it('detecta preguntas con cualquier signo', () => {
    expect(asksQuestion('¿Venís el sábado')).toBe(true);
    expect(asksQuestion('Can you send it?')).toBe(true);
    expect(asksQuestion('それは何？')).toBe(true);
    expect(asksQuestion('Gracias')).toBe(false);
    expect(asksQuestion(null)).toBe(false);
  });

  it('las marcas van en orden VIP, pregunta, tuyo', () => {
    expect(firstUpReasons(c('a', 1, { vip: true, preview: '¿y?', mine: true }))).toEqual(['vip', 'question', 'mine']);
    expect(firstUpReasons(c('a', 1, { preview: 'ok' }))).toEqual([]);
  });

  it('sin marcas, primero el que espera hace más', () => {
    expect(ids(rankFirstUp([c('new', 1), c('old', 50), c('mid', 10)], NOW))).toEqual(['old', 'mid', 'new']);
  });

  it('un VIP con una pregunta de hace una hora pasa a un gracias de ayer, pero no a uno de tres días', () => {
    const list = [c('thanks', 24, { preview: 'Gracias' }), c('vip', 1, { vip: true, preview: '¿Me mandás la factura?' }), c('stale', 80, { preview: 'Hola' })];
    expect(ids(rankFirstUp(list, NOW))).toEqual(['stale', 'vip', 'thanks']);
  });

  it('la espera tiene tope de tres días; a igual puntaje, el que espera hace más', () => {
    expect(firstUpScore(c('a', 500), NOW)).toBe(72);
    expect(ids(rankFirstUp([c('b', 100), c('a', 500)], NOW))).toEqual(['a', 'b']);
  });

  it('lo tuyo suma un día', () => {
    expect(ids(rankFirstUp([c('other', 20), c('mine', 1, { mine: true })], NOW))).toEqual(['mine', 'other']);
  });

  it('lee fechas de SQLite como UTC y sin fecha cuenta como recién llegado', () => {
    const sqlite = new Date(NOW - 5 * 3_600_000).toISOString().replace('T', ' ').slice(0, 19);
    expect(firstUpScore({ id: 'x', waitingSince: sqlite }, NOW)).toBeCloseTo(5, 5);
    expect(firstUpScore(c('y', null), NOW)).toBe(0);
    expect(firstUpScore({ id: 'z', waitingSince: 'no es fecha' }, NOW)).toBe(0);
    expect(firstUpScore(c('future', -3), NOW)).toBe(0);
  });

  it('desempata por id y no repite chats', () => {
    expect(ids(rankFirstUp([c('b', 2), c('a', 2), c('a', 2)], NOW))).toEqual(['a', 'b']);
  });

  it('no cambia la lista de entrada', () => {
    const list = [c('new', 1), c('old', 50)];
    rankFirstUp(list, NOW);
    expect(ids(list)).toEqual(['new', 'old']);
  });
});
