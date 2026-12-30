import { describe, expect, it } from 'vitest';
import { findMentions } from '@/lib/hiring/mentions';

// Un nombre que es el comienzo de otro ("Ana" y "Ana López") no se lleva la mención del más largo.
describe('Hiring findMentions: el nombre más largo gana', () => {
  const people = [
    { userId: 'ana', name: 'Ana' },
    { userId: 'ana-lopez', name: 'Ana López' },
    { userId: 'bruno', name: 'Bruno' },
    { userId: 'bruno-diaz', name: 'Bruno Diaz Paz' },
  ];

  it('@Ana López avisa solo a Ana López', () => {
    expect(findMentions('fijate @Ana López', people)).toEqual(['ana-lopez']);
  });

  it('@Ana sola sigue avisando a Ana', () => {
    expect(findMentions('@Ana, mirá esto', people)).toEqual(['ana']);
  });

  it('las dos en la misma nota avisan a las dos, en el orden de la lista', () => {
    expect(findMentions('@ana lópez y @ana', people)).toEqual(['ana', 'ana-lopez']);
  });

  it('el nombre completo más largo gana aunque el corto sea un nombre completo', () => {
    expect(findMentions('@Bruno Diaz Paz', people)).toEqual(['bruno-diaz']);
  });

  it('un primer nombre único no se come el nombre completo de otro', () => {
    const p = [
      { userId: 'marta', name: 'Marta Ruiz' },
      { userId: 'marta-sola', name: 'Marta' },
      { userId: 'ivan', name: 'Ivan Paz' },
    ];
    expect(findMentions('@Ivan Paz', p)).toEqual(['ivan']);
    expect(findMentions('@Ivan', p)).toEqual(['ivan']);
    expect(findMentions('@Marta Ruiz', p)).toEqual(['marta']);
  });

  it('sigue ignorando emails y palabras pegadas', () => {
    expect(findMentions('x@Ana.com @Anabel', people)).toEqual([]);
  });
});
