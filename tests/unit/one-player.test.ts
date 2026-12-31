import { describe, expect, it } from 'vitest';
import { ONE_PLAYER_ATTR, othersToPause, startsOnItsOwnRef } from '@/lib/one-player';

type Fake = { name: string; paused: boolean; muted: boolean; hasAttribute: (a: string) => boolean };
const media = (name: string, o: { paused?: boolean; muted?: boolean; marked?: boolean } = {}): Fake => ({
  name,
  paused: o.paused ?? false,
  muted: o.muted ?? false,
  hasAttribute: (a) => a === ONE_PLAYER_ATTR && (o.marked ?? true),
});
const names = (xs: Fake[]) => xs.map((x) => x.name);

describe('othersToPause', () => {
  it('una nota de voz que suena se pausa cuando empieza un video', () => {
    const voice = media('voice');
    const video = media('video');
    expect(names(othersToPause(video, [voice, video]))).toEqual(['voice']);
  });

  it('pausa todos los que suenan menos el que empieza', () => {
    const a = media('a');
    const b = media('b');
    const c = media('c', { paused: true });
    const d = media('d');
    expect(names(othersToPause(d, [a, b, c, d]))).toEqual(['a', 'b']);
  });

  it('un GIF (sin sonido) no pausa nada ni se pausa', () => {
    const voice = media('voice');
    const gif = media('gif', { muted: true });
    expect(othersToPause(gif, [voice, gif])).toEqual([]);
    expect(othersToPause(voice, [voice, gif])).toEqual([]);
  });

  it('lo que no es de un chat (una llamada, una sala) no se toca ni pausa', () => {
    const voice = media('voice');
    const call = media('call', { marked: false });
    expect(othersToPause(voice, [voice, call])).toEqual([]);
    expect(othersToPause(call, [voice, call])).toEqual([]);
  });
});

describe('startsOnItsOwnRef: el video del visor pausa lo otro al montarse', () => {
  it('pausa la nota de voz que suena antes de que el video arranque, y escucha su play', () => {
    const paused: string[] = [];
    const listeners: string[] = [];
    const voice = { ...media('voice'), pause: () => paused.push('voice') };
    const video = {
      ...media('video', { paused: true }),
      pause: () => paused.push('video'),
      ownerDocument: { querySelectorAll: () => [voice, video] },
      addEventListener: (type: string) => listeners.push(type),
      removeEventListener: (type: string) => listeners.splice(listeners.indexOf(type), 1),
    };
    const stop = startsOnItsOwnRef(video as unknown as HTMLMediaElement);
    expect(paused).toEqual(['voice']);
    expect(listeners).toEqual(['play', 'playing']);
    stop?.();
    expect(listeners).toEqual([]);
    expect(startsOnItsOwnRef(null)).toBeUndefined();
  });
});
