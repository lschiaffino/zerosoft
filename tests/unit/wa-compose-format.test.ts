import { describe, expect, it } from 'vitest';
import { applyEdit, formatForKey, formatSelection, type WaFormat } from '@/lib/wa-compose-format';
import { parseWa } from '@/components/groups/wa/rich';

/** Aplica el formato a lo elegido ([start, end)) y devuelve el texto nuevo y lo que queda elegido. */
function run(text: string, start: number, end: number, kind: WaFormat) {
  const e = formatSelection(text, start, end, kind);
  if (!e) return null;
  const out = applyEdit(text, e);
  return { text: out, selected: out.slice(e.selStart, e.selEnd) };
}
const sel = (text: string, part: string) => [text.indexOf(part), text.indexOf(part) + part.length] as const;

describe('formato del campo de un chat (como WhatsApp Web)', () => {
  it('envuelve lo elegido con los marcadores de WhatsApp y deja elegido el texto', () => {
    const t = 'nos vemos mañana temprano';
    const [a, b] = sel(t, 'mañana');
    expect(run(t, a, b, 'bold')).toEqual({ text: 'nos vemos *mañana* temprano', selected: 'mañana' });
    expect(run(t, a, b, 'italic')?.text).toBe('nos vemos _mañana_ temprano');
    expect(run(t, a, b, 'strike')?.text).toBe('nos vemos ~mañana~ temprano');
    expect(run(t, a, b, 'mono')?.text).toBe('nos vemos ```mañana``` temprano');
    expect(run(t, a, b, 'code')?.text).toBe('nos vemos `mañana` temprano');
  });

  it('lo que sale se pinta con ese formato (el mismo parser que la burbuja)', () => {
    const t = 'hola mundo';
    const out = run(t, 5, 10, 'bold')!.text;
    expect(parseWa(out)).toEqual(['hola ', { kind: 'b', children: ['mundo'] }]);
  });

  it('aplicarlo otra vez lo saca (marcadores afuera o adentro de lo elegido)', () => {
    const t = 'nos vemos *mañana* temprano';
    const [a, b] = sel(t, 'mañana');
    expect(run(t, a, b, 'bold')).toEqual({ text: 'nos vemos mañana temprano', selected: 'mañana' });
    const [c, d] = sel(t, '*mañana*');
    expect(run(t, c, d, 'bold')).toEqual({ text: 'nos vemos mañana temprano', selected: 'mañana' });
  });

  it('no deja espacios del lado de adentro (WhatsApp no lo pintaría)', () => {
    const t = 'dale  ok  listo';
    expect(run(t, 4, 10, 'bold')?.text).toBe('dale  *ok*  listo');
  });

  it('sin nada elegido (o solo espacios) no hace nada', () => {
    expect(formatSelection('hola', 2, 2, 'bold')).toBeNull();
    expect(formatSelection('a   b', 1, 4, 'italic')).toBeNull();
  });

  it('en varios renglones, cada renglón con texto por separado', () => {
    const t = 'uno\ndos\n\ntres';
    expect(run(t, 0, t.length, 'bold')?.text).toBe('*uno*\n*dos*\n\n*tres*');
    expect(run('*uno*\n*dos*', 0, 11, 'bold')?.text).toBe('uno\ndos');
  });

  it('viñetas, lista numerada y cita van por renglón, y aplicarlas otra vez las saca', () => {
    const t = 'pan\nleche\nhuevos';
    expect(run(t, 0, t.length, 'bullets')?.text).toBe('- pan\n- leche\n- huevos');
    expect(run(t, 0, t.length, 'numbers')?.text).toBe('1. pan\n2. leche\n3. huevos');
    expect(run(t, 0, t.length, 'quote')?.text).toBe('> pan\n> leche\n> huevos');
    expect(run('- pan\n- leche', 0, 13, 'bullets')?.text).toBe('pan\nleche');
    // De viñetas a números: cambia el prefijo, no lo suma.
    expect(run('- pan\n- leche', 0, 13, 'numbers')?.text).toBe('1. pan\n2. leche');
  });

  it('con el cursor solo, el renglón donde está; el cursor queda al final', () => {
    const t = 'hola\ncomprar pan';
    const at = t.indexOf('pan');
    const e = formatSelection(t, at, at, 'bullets')!;
    const out = applyEdit(t, e);
    expect(out).toBe('hola\n- comprar pan');
    expect(e.selStart).toBe(out.length);
    expect(e.selEnd).toBe(out.length);
  });

  it('una selección que termina al principio de un renglón no lo toma', () => {
    const t = 'uno\ndos\ntres';
    expect(run(t, 0, 8, 'quote')?.text).toBe('> uno\n> dos\ntres');
  });

  it('atajos como WhatsApp de escritorio', () => {
    const k = (key: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) =>
      formatForKey({ key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods });
    expect(k('b', { metaKey: true })).toBe('bold');
    expect(k('i', { ctrlKey: true })).toBe('italic');
    expect(k('X', { metaKey: true, shiftKey: true })).toBe('strike');
    expect(k('M', { ctrlKey: true, shiftKey: true })).toBe('mono');
    expect(k('b')).toBeNull();
    expect(k('b', { metaKey: true, altKey: true })).toBeNull();
    expect(k('k', { metaKey: true })).toBeNull();
  });
});
