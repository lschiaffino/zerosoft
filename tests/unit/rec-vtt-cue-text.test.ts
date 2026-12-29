import { describe, expect, it } from 'vitest';
import { segmentsToVtt } from '@/lib/rec-schema';

/** Texto de los cues (lo que viene después de la línea de tiempos), separado por bloques. */
function cues(vtt: string): string[][] {
  return vtt
    .replace(/^WEBVTT\n\n/, '')
    .trim()
    .split(/\n\n/)
    .map((block) => block.split('\n'));
}

describe('subtítulos de Rec: texto de cada cue', () => {
  it('escapa <, > y & (en WebVTT son marcado y se pierde el texto)', () => {
    const vtt = segmentsToVtt([{ start: 0, end: 2, text: 'si x < 5 y y > 2 & listo <b>no</b>' }]);
    expect(vtt).toContain('si x &lt; 5 y y &gt; 2 &amp; listo &lt;b&gt;no&lt;/b&gt;');
    expect(vtt).not.toContain('<b>');
  });

  it('una línea en blanco dentro del segmento no corta el cue', () => {
    const vtt = segmentsToVtt([
      { start: 0, end: 4, text: 'Primer párrafo.\n\n2\nSegundo párrafo.' },
      { start: 5, end: 6, text: 'otro' },
    ]);
    const blocks = cues(vtt);
    expect(blocks).toHaveLength(2);
    expect(blocks[0][0]).toBe('1');
    expect(blocks[0].slice(2).join(' ')).toBe('Primer párrafo. 2 Segundo párrafo.');
    expect(blocks[1][0]).toBe('2');
    expect(blocks[1][2]).toBe('otro');
  });

  it('sigue cambiando --> para que no parezca una línea de tiempos', () => {
    expect(segmentsToVtt([{ start: 0, end: 1, text: 'a --> b' }])).toContain('a → b');
  });
});
