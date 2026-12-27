import { describe, expect, it } from 'vitest';
import { fieldsIn, firstFieldIn, nextField } from '@/lib/snippet-fields';
import { fillSnippet } from '@/lib/inbox/types';

describe('campos para completar en snippets', () => {
  const text = 'Hola Ana, te paso el precio {precio} para el {día de entrega}. Saludos';

  it('encuentra los campos entre llaves, sin vacíos ni saltos de línea (de {{z}} queda el de adentro)', () => {
    expect(fieldsIn(text).map((f) => text.slice(f.start, f.end))).toEqual(['{precio}', '{día de entrega}']);
    expect(fieldsIn('a { } b {} c {x\ny} d {{z}}')).toEqual([{ start: 22, end: 25 }]);
    expect(fieldsIn(`{${'x'.repeat(41)}}`)).toEqual([]);
  });

  it('el primer campo que trae lo insertado, no uno que ya estaba en el campo', () => {
    const before = '{viejo} ';
    const full = before + text;
    const f = firstFieldIn(full, before.length, full.length);
    expect(f && full.slice(f.start, f.end)).toBe('{precio}');
    expect(firstFieldIn('sin campos', 0, 10)).toBeNull();
  });

  it('Tab va al siguiente y Shift+Tab al anterior; null al terminar', () => {
    const [a, b] = fieldsIn(text);
    expect(nextField(text, a.start, a.end)).toEqual(b);
    // Ya escribió algo en el primero: el cursor queda antes del segundo.
    const typed = text.replace('{precio}', '120');
    const at = typed.indexOf('120') + 3;
    expect(typed.slice(nextField(typed, at, at)!.start, nextField(typed, at, at)!.end)).toBe('{día de entrega}');
    expect(nextField(text, b.start, b.end)).toBeNull();
    expect(nextField(text, b.start, b.end, true)).toEqual(a);
    expect(nextField(text, a.start, a.end, true)).toBeNull();
  });

  it('las variables conocidas se reemplazan y el resto queda como campo', () => {
    const out = fillSnippet('{first_name} {apellido}: nos vemos el {fecha}', 'Ana María Pérez');
    expect(out).toBe('Ana María Pérez: nos vemos el {fecha}');
    expect(fillSnippet('Hola {last_name}', 'Ana')).toBe('Hola ');
    expect(fieldsIn(out)).toHaveLength(1);
  });
});
