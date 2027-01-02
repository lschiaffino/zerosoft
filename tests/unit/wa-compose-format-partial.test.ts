import { describe, expect, it } from 'vitest';
import { applyEdit, formatSelection, type WaFormat } from '@/lib/wa-compose-format';
import { parseWa, plainWa } from '@/components/groups/wa/rich';

/** Aplica el formato a `part` (la primera vez que aparece, o desde `from`) y devuelve el texto y lo elegido. */
function run(text: string, part: string, kind: WaFormat = 'bold', from = 0) {
  const a = text.indexOf(part, from);
  const e = formatSelection(text, a, a + part.length, kind);
  if (!e) return null;
  const out = applyEdit(text, e);
  return { text: out, selected: out.slice(e.selStart, e.selEnd) };
}

describe('formato sobre parte de un tramo que ya lo tiene (como un editor de texto)', () => {
  it('sacarle la negrita a una palabra de una frase en negrita parte el tramo', () => {
    expect(run('*hola mundo*', 'mundo')).toEqual({ text: '*hola* mundo', selected: 'mundo' });
    expect(run('*hola mundo*', 'hola')).toEqual({ text: 'hola *mundo*', selected: 'hola' });
    expect(run('ok *uno dos tres* listo', 'dos')).toEqual({ text: 'ok *uno* dos *tres* listo', selected: 'dos' });
    // Media palabra toma la palabra entera, como al ponerla.
    expect(run('*hola mundo*', 'und')?.text).toBe('*hola* mundo');
  });

  it('lo mismo con cursiva, tachado y código', () => {
    expect(run('_nos vemos mañana_', 'vemos', 'italic')?.text).toBe('_nos_ vemos _mañana_');
    expect(run('~precio viejo~', 'viejo', 'strike')?.text).toBe('~precio~ viejo');
    expect(run('`npm run dev`', 'dev', 'code')?.text).toBe('`npm run` dev');
  });

  it('lo que sale se pinta bien: la palabra sin negrita y el resto con', () => {
    const out = run('*uno dos tres*', 'dos')!.text;
    expect(parseWa(out)).toEqual([{ kind: 'b', children: ['uno'] }, ' dos ', { kind: 'b', children: ['tres'] }]);
  });

  it('respeta los otros formatos de adentro', () => {
    expect(run('*hola _linda_ gente*', 'gente')?.text).toBe('*hola _linda_* gente');
  });

  it('si no se puede partir sin dejar marcadores sueltos, saca el formato de todo el tramo', () => {
    // "*hola,*mundo" no lo pinta WhatsApp (el * de cierre pegado a una letra).
    const out = run('*hola,mundo*', 'mundo')!;
    expect(out.text).toBe('hola,mundo');
    // Cruzando otro formato ("_" queda partido): tampoco.
    const nested = run('*_hola mundo_*', 'mundo')!.text;
    expect(plainWa(nested)).toBe('hola mundo');
    expect(nested).not.toContain('*');
  });

  it('elegir algo que empieza en negrita y sigue afuera la extiende a todo (no anida)', () => {
    expect(run('*hola* mundo', 'hola mundo')).toEqual({ text: '*hola mundo*', selected: 'hola mundo' });
    expect(run('hola *mundo* chau', 'hola *mun')?.text).toBe('*hola mundo* chau');
    expect(run('*a* *b*', 'a* *b')?.text).toBe('*a b*');
  });

  it('elegir varios tramos en negrita con texto entre medio pone todo en negrita', () => {
    expect(run('*a* b *c*', '*a* b *c*')?.text).toBe('*a b c*');
    expect(run('*a* b *c*', 'a* b *c')?.text).toBe('*a b c*');
  });

  it('ponerle negrita a una palabra entre dos en negrita junta todo en un tramo', () => {
    expect(run('*hola* mundo *chau*', 'mundo')?.text).toBe('*hola mundo chau*');
    expect(run('*hola* mundo chau', 'mundo')?.text).toBe('*hola mundo* chau');
    // Con un signo entre medio no se juntan.
    expect(run('*hola*, mundo', 'mundo')?.text).toBe('*hola*, *mundo*');
  });

  it('lo que ya andaba sigue igual', () => {
    expect(run('nos vemos *mañana* temprano', 'mañana')?.text).toBe('nos vemos mañana temprano');
    expect(run('nos vemos *mañana* temprano', '*mañana*')?.text).toBe('nos vemos mañana temprano');
    expect(run('hola mundo', 'mundo')?.text).toBe('hola *mundo*');
    expect(run('hola *mundo* chau', 'hola *mundo* chau')?.text).toBe('*hola mundo chau*');
  });
});
