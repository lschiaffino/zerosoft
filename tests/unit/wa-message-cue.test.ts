import { describe, expect, it } from 'vitest';
import { badgeText, CUE_SOUND_GAP_MS, cueSoundOn, emptyCueMemory, mayPlayCue, newMessageChats, titleWithUnread, type CueRow } from '@/lib/wa-message-cue';

const row = (id: string, unread: number, at: string | null, muted = false): CueRow => ({ id, unread, muted, at });
const T = (min: number) => new Date(Date.UTC(2026, 0, 5, 10, min)).toISOString();

describe('newMessageChats', () => {
  it('la primera lectura no avisa: solo fija el punto de partida', () => {
    const res = newMessageChats(null, [row('a', 3, T(1)), row('b', 0, T(2))]);
    expect(res.fresh).toEqual([]);
    expect(res.memory.newest).toBe(T(2));
    expect(res.memory.unread.get('a')).toBe(3);
  });

  it('avisa del chat que recibió un mensaje más nuevo que todo lo visto', () => {
    const first = newMessageChats(null, [row('a', 0, T(1)), row('b', 0, T(2))]);
    const res = newMessageChats(first.memory, [row('a', 1, T(5)), row('b', 0, T(2))]);
    expect(res.fresh).toEqual(['a']);
    expect(res.memory.newest).toBe(T(5));
  });

  it('dos chats con mensajes nuevos entre dos lecturas avisan los dos', () => {
    const first = newMessageChats(null, [row('a', 0, T(1)), row('b', 2, T(2))]);
    const res = newMessageChats(first.memory, [row('a', 1, T(5)), row('b', 3, T(4))]);
    expect(res.fresh.sort()).toEqual(['a', 'b']);
  });

  it('un chat silenciado no avisa', () => {
    const first = newMessageChats(null, [row('a', 0, T(1), true)]);
    expect(newMessageChats(first.memory, [row('a', 1, T(5), true)]).fresh).toEqual([]);
  });

  it('marcar como no leído a mano no avisa (la fecha no cambia)', () => {
    const first = newMessageChats(null, [row('a', 0, T(1)), row('b', 0, T(2))]);
    expect(newMessageChats(first.memory, [row('a', 1, T(1)), row('b', 0, T(2))]).fresh).toEqual([]);
  });

  it('lo que mando yo (fecha nueva, sin no leídos) no avisa', () => {
    const first = newMessageChats(null, [row('a', 0, T(1))]);
    expect(newMessageChats(first.memory, [row('a', 0, T(5))]).fresh).toEqual([]);
  });

  it('filas viejas que aparecen al cambiar de filtro o paginar no avisan', () => {
    const first = newMessageChats(null, [row('a', 0, T(10))]);
    expect(newMessageChats(first.memory, [row('a', 0, T(10)), row('viejo', 4, T(3))]).fresh).toEqual([]);
  });

  it('un chat nuevo (que no estaba) con un mensaje recién llegado avisa', () => {
    const first = newMessageChats(null, [row('a', 0, T(10))]);
    expect(newMessageChats(first.memory, [row('a', 0, T(10)), row('nuevo', 1, T(11))]).fresh).toEqual(['nuevo']);
  });

  it('con la lista vacía de entrada, el primer chat que llega avisa', () => {
    const res = newMessageChats(emptyCueMemory(), [row('a', 1, T(1))]);
    expect(res.fresh).toEqual(['a']);
  });

  it('leer el chat y que llegue otro mensaje vuelve a avisar', () => {
    let m = newMessageChats(null, [row('a', 0, T(1))]).memory;
    m = newMessageChats(m, [row('a', 1, T(2))]).memory;
    m = newMessageChats(m, [row('a', 0, T(2))]).memory;
    expect(newMessageChats(m, [row('a', 1, T(3))]).fresh).toEqual(['a']);
  });

  it('la misma lectura dos veces avisa una sola vez', () => {
    const first = newMessageChats(null, [row('a', 0, T(1))]);
    const second = newMessageChats(first.memory, [row('a', 1, T(2))]);
    expect(second.fresh).toEqual(['a']);
    expect(newMessageChats(second.memory, [row('a', 1, T(2))]).fresh).toEqual([]);
  });

  it('la memoria no crece sin tope', () => {
    const many = Array.from({ length: 2500 }, (_, i) => row(`c${i}`, 0, T(0)));
    const res = newMessageChats(null, many);
    expect(res.memory.unread.size).toBe(2000);
    expect(res.memory.unread.has('c2499')).toBe(true);
    expect(res.memory.unread.has('c0')).toBe(false);
  });
});

describe('título e ícono', () => {
  it('pone la cuenta adelante del título', () => {
    expect(titleWithUnread(3, 'Inbox · Lines')).toBe('(3) Inbox · Lines');
    expect(titleWithUnread(0, 'Inbox · Lines')).toBe('Inbox · Lines');
    expect(titleWithUnread(120, 'Inbox')).toBe('(99+) Inbox');
    expect(titleWithUnread(-2, 'Inbox')).toBe('Inbox');
    expect(titleWithUnread(Number.NaN, 'Inbox')).toBe('Inbox');
  });

  it('el punto del ícono lleva la cuenta, o nada', () => {
    expect(badgeText(0)).toBe('');
    expect(badgeText(7)).toBe('7');
    expect(badgeText(99)).toBe('99');
    expect(badgeText(100)).toBe('99+');
  });
});

describe('sonido', () => {
  it('suena salvo que se haya apagado en este navegador', () => {
    expect(cueSoundOn(null)).toBe(true);
    expect(cueSoundOn(undefined)).toBe(true);
    expect(cueSoundOn('off')).toBe(false);
  });

  it('una ráfaga suena una vez', () => {
    expect(mayPlayCue(0, 10_000)).toBe(true);
    expect(mayPlayCue(10_000, 10_000 + CUE_SOUND_GAP_MS - 1)).toBe(false);
    expect(mayPlayCue(10_000, 10_000 + CUE_SOUND_GAP_MS)).toBe(true);
  });
});
