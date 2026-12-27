import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-flow-atom-author',
  date: '2026-12-27',
  title: {
    en: 'Flow: the author of an Atom feed item comes as a name',
    es: 'Flow: el autor de un ítem de un feed Atom llega como nombre',
    pt: 'Flow: o autor de um item de um feed Atom chega como nome',
  },
  items: [
    {
      product: 'flow',
      en: 'With the New items trigger on an Atom feed (YouTube channels, GitHub releases, Blogger), the author field carried the raw feed markup, name and link included. Now it is just the author\'s name, ready to use in a message. RSS feeds work as before.',
      es: 'Con el trigger Ítems nuevos sobre un feed Atom (canales de YouTube, releases de GitHub, Blogger), el campo autor traía el código crudo del feed, con nombre y link. Ahora es solo el nombre del autor, listo para usar en un mensaje. Los feeds RSS siguen igual.',
      pt: 'Com o gatilho Itens novos sobre um feed Atom (canais do YouTube, releases do GitHub, Blogger), o campo autor trazia o código cru do feed, com nome e link. Agora é só o nome do autor, pronto para usar em uma mensagem. Os feeds RSS continuam iguais.',
    },
  ],
} satisfies ChangelogEntry;
