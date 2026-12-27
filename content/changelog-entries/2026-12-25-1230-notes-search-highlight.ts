import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1230-notes-search-highlight',
  date: '2026-12-25',
  title: {
    en: 'Notes: search matches are highlighted in the list',
    es: 'Notes: las coincidencias de la búsqueda se resaltan en la lista',
    pt: 'Notes: as correspondências da busca ficam destacadas na lista',
  },
  items: [
    {
      product: 'notes',
      en: 'When you search in Notes, the words you typed are now highlighted in each note title and preview, so you can see why a note showed up. Operators like tag: and notebook: still filter as before and are not highlighted.',
      es: 'Cuando buscás en Notes, las palabras que escribiste ahora se resaltan en el título y la vista previa de cada nota, así ves por qué apareció. Los operadores como tag: y notebook: siguen filtrando igual y no se resaltan.',
      pt: 'Ao buscar no Notes, as palavras digitadas agora ficam destacadas no título e na prévia de cada nota, e você vê por que ela apareceu. Operadores como tag: e notebook: continuam filtrando como antes e não são destacados.',
    },
  ],
} satisfies ChangelogEntry;
