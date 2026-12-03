import { describe, expect, it } from 'vitest';
import { REC_SPEEDS, bufferedFractions, parseSpeed, resumeAt, resumeKey, stepSpeed } from '@/lib/rec-player';

describe('velocidades del reproductor de Rec', () => {
  it('trae las de Loom, con 1.2x, 1.5x, 1.7x y 2x', () => {
    for (const s of [0.5, 1, 1.2, 1.5, 1.7, 2]) expect(REC_SPEEDS).toContain(s);
  });
  it('sube y baja de a una y se queda en los extremos', () => {
    expect(stepSpeed(1, 1)).toBe(1.2);
    expect(stepSpeed(1.2, 1)).toBe(1.5);
    expect(stepSpeed(1, -1)).toBe(0.8);
    expect(stepSpeed(2.5, 1)).toBe(2.5);
    expect(stepSpeed(0.5, -1)).toBe(0.5);
    // Una que no está en la lista va a la más cercana en esa dirección.
    expect(stepSpeed(1.1, 1)).toBe(1.2);
    expect(stepSpeed(1.1, -1)).toBe(1);
  });
  it('una guardada rara vuelve a 1', () => {
    expect(parseSpeed('1.7')).toBe(1.7);
    expect(parseSpeed('3')).toBe(1);
    expect(parseSpeed(null)).toBe(1);
    expect(parseSpeed('abc')).toBe(1);
  });
});

describe('lo que ya bajó, en la línea de tiempo', () => {
  it('en fracción de lo visible, con el recorte corrido', () => {
    expect(bufferedFractions([[0, 5]], 0, 10)).toEqual([[0, 0.5]]);
    // Recorte de 2 s al principio: lo bajado de 0 a 5 es de 0 a 3 de lo visible (de 8).
    expect(bufferedFractions([[0, 5]], 2, 8)).toEqual([[0, 0.375]]);
  });
  it('junta tramos pegados y ordena', () => {
    expect(bufferedFractions([[6, 8], [0, 3], [3.1, 4]], 0, 10)).toEqual([
      [0, 0.4],
      [0.6, 0.8],
    ]);
  });
  it('corta lo que queda fuera de lo visible y descarta lo vacío', () => {
    expect(bufferedFractions([[9, 20]], 0, 10)).toEqual([[0.9, 1]]);
    expect(bufferedFractions([[0, 1]], 2, 8)).toEqual([]);
    expect(bufferedFractions([[0, 1]], 0, 0)).toEqual([]);
    expect(bufferedFractions([[0, Infinity]], 0, 10)).toEqual([[0, 1]]);
  });
});

describe('seguir donde quedó', () => {
  it('solo pasado el principio y antes del final', () => {
    expect(resumeAt(null, 60)).toBeNull();
    expect(resumeAt(2, 60)).toBeNull();
    expect(resumeAt(30.04, 60)).toBe(30);
    expect(resumeAt(56, 60)).toBeNull();
    expect(resumeAt(Number.NaN, 60)).toBeNull();
    expect(resumeAt(10, 0)).toBeNull();
  });
  it('la clave es el archivo del video, sin versión ni tipo, y solo de Rec', () => {
    expect(resumeKey('/api/rec/videos/abc/file?kind=play&v=1')).toBe('zs-rec-pos:/api/rec/videos/abc/file');
    expect(resumeKey('/api/rec/v/share123/file?kind=play')).toBe('zs-rec-pos:/api/rec/v/share123/file');
    expect(resumeKey('https://example.com/x.mp4')).toBeNull();
  });
});
