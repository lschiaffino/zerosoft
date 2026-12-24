import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-1800-track-search-words',
  date: '2026-12-24',
  title: {
    en: 'Track: search by several words in any order',
    es: 'Track: buscá con varias palabras en cualquier orden',
    pt: 'Track: busque com várias palavras em qualquer ordem',
  },
  items: [
    {
      product: 'track',
      en: 'Searching issues no longer needs the exact phrase. Type a few words you remember and Track finds the issues that have all of them, in any order, even when one is in the title and another in the description or in a comment. Issues with the words in the title come first. Put a phrase in quotes to find it exactly as written. It works on the Search page and in the search box of every list.',
      es: 'Buscar issues ya no necesita la frase exacta. Escribí algunas palabras que te acordás y Track encuentra los issues que las tienen todas, en cualquier orden, aunque una esté en el título y otra en la descripción o en un comentario. Los issues que tienen las palabras en el título van primero. Poné una frase entre comillas para buscarla tal cual. Funciona en la página Buscar y en la búsqueda de cada lista.',
      pt: 'Buscar issues não precisa mais da frase exata. Digite algumas palavras que você lembra e o Track encontra os issues que têm todas elas, em qualquer ordem, mesmo quando uma está no título e outra na descrição ou em um comentário. Os issues com as palavras no título vêm primeiro. Coloque uma frase entre aspas para buscá-la exatamente como está escrita. Funciona na página Buscar e na busca de cada lista.',
    },
  ],
} satisfies ChangelogEntry;
