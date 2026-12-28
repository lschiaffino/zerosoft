import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-0331-track-favorite-docs',
  date: '2026-12-23',
  title: {
    en: 'Track: favorite documents',
    es: 'Track: documentos favoritos',
    pt: 'Track: documentos favoritos',
  },
  items: [
    {
      product: 'track',
      en: 'Each document of a project, initiative or team has a star in its list, as in Linear. It adds the document to Favorites in the Track sidebar, where it opens in Docs and can go in a folder like any other favorite. Another click on the star removes it. Only documents you can open in Docs show up, and an archived page leaves the list.',
      es: 'Cada documento de un project, una iniciativa o un team tiene una estrella en su lista, como en Linear. Suma el documento a Favoritos en el sidebar de Track, donde se abre en Docs y puede ir en una carpeta como cualquier favorito. Otro clic en la estrella lo saca. Solo aparecen los documentos que podés abrir en Docs, y una página archivada sale de la lista.',
      pt: 'Cada documento de um project, uma iniciativa ou um time tem uma estrela na lista, como no Linear. Ela adiciona o documento aos Favoritos na barra lateral do Track, onde ele abre no Docs e pode ficar numa pasta como qualquer favorito. Outro clique na estrela o remove. Só aparecem os documentos que você pode abrir no Docs, e uma página arquivada sai da lista.',
    },
  ],
} satisfies ChangelogEntry;
