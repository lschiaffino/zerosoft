import { describe, expect, it } from 'vitest';
import { applyEdit, formatSelection, type WaFormat } from '@/lib/wa-compose-format';
import { parseWa } from '@/components/groups/wa/rich';

function run(text: string, start: number, end: number, kind: WaFormat) {
  const e = formatSelection(text, start, end, kind);
  if (!e) return null;
  const out = applyEdit(text, e);
  return { text: out, selected: out.slice(e.selStart, e.selEnd) };
}
const sel = (text: string, part: string) => [text.indexOf(part), text.indexOf(part) + part.length] as const;

describe('formato sobre parte de una palabra o sobre algo que ya tiene formato', () => {
  it('parte de una palabra: toma la palabra entera, porque WhatsApp no pinta media palabra', () => {
    const t = 'precio especial hoy';
    const [a, b] = sel(t, 'pecia');
    expect(run(t, a, b, 'bold')).toEqual({ text: 'precio *especial* hoy', selected: 'especial' });
    // El final de una palabra y el principio de otra: las dos enteras.
    const [c, d] = sel(t, 'cio espe');
    expect(run(t, c, d, 'italic')?.text).toBe('_precio especial_ hoy');
  });

  it('lo que sale siempre se pinta con ese formato (el mismo parser que la burbuja)', () => {
    const cases: Array<[string, string, WaFormat, 'b' | 'i' | 's' | 'code']> = [
      ['holamundo', 'mundo', 'bold', 'b'],
      ['año2027 listo', '2027', 'strike', 's'],
      ['ver fotografías', 'grafía', 'italic', 'i'],
      ['correr npm install ya', 'm inst', 'code', 'code'],
    ];
    for (const [t, part, kind, node] of cases) {
      const [a, b] = sel(t, part);
      const out = run(t, a, b, kind)!.text;
      expect(parseWa(out).some((n) => typeof n !== 'string' && n.kind === node), `${t} → ${out}`).toBe(true);
    }
  });

  it('con signos pegados: solo hasta donde hay letras y números', () => {
    const t = '¡Oferta! 50%off';
    const [a, b] = sel(t, 'fer');
    expect(run(t, a, b, 'bold')?.text).toBe('¡*Oferta*! 50%off');
  });

  it('elegir algo que ya tiene una parte con el mismo formato no anida marcadores', () => {
    const t = 'hola *mundo* chau';
    expect(run(t, 0, t.length, 'bold')).toEqual({ text: '*hola mundo chau*', selected: 'hola mundo chau' });
    expect(parseWa('*hola mundo chau*')).toEqual([{ kind: 'b', children: ['hola mundo chau'] }]);
    // Otro formato adentro se queda: negrita con una cursiva adentro.
    expect(run('hola _mundo_ chau', 0, 17, 'bold')?.text).toBe('*hola _mundo_ chau*');
  });

  it('palabra entera, el mismo texto de siempre; y sacar el formato sigue andando', () => {
    const t = 'nos vemos mañana';
    const [a, b] = sel(t, 'mañana');
    expect(run(t, a, b, 'bold')?.text).toBe('nos vemos *mañana*');
    const f = 'nos vemos *mañana*';
    const [c, d] = sel(f, 'aña');
    expect(run(f, c, d, 'bold')).toEqual({ text: 'nos vemos mañana', selected: 'mañana' });
  });

  it('el monoespaciado (```) sigue siendo exactamente lo elegido', () => {
    expect(run('holamundo', 4, 9, 'mono')?.text).toBe('hola```mundo```');
  });
});
