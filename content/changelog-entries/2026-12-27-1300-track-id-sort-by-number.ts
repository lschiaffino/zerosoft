import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1300-track-id-sort-by-number',
  date: '2026-12-27',
  title: {
    en: 'Track: sorting by ID puts ENG-2 before ENG-10',
    es: 'Track: ordenar por ID pone ENG-2 antes que ENG-10',
    pt: 'Track: ordenar por ID coloca ENG-2 antes de ENG-10',
  },
  items: [
    {
      product: 'track',
      en: 'Sorting a list by ID compared the IDs as text, so ENG-10 and ENG-11 came before ENG-2. Now issues are ordered by the team prefix and then by their number, as in Linear, in Display › Ordering and in the ID column of tables.',
      es: 'Ordenar una lista por ID comparaba los IDs como texto, así que ENG-10 y ENG-11 salían antes que ENG-2. Ahora los issues se ordenan por el prefijo del team y después por su número, como en Linear, en Display › Ordenar y en la columna ID de las tablas.',
      pt: 'Ordenar uma lista por ID comparava os IDs como texto, então ENG-10 e ENG-11 vinham antes de ENG-2. Agora os issues são ordenados pelo prefixo do time e depois pelo número, como no Linear, em Display › Ordenar e na coluna ID das tabelas.',
    },
  ],
} satisfies ChangelogEntry;
