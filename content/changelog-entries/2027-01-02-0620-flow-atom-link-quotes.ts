import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-0620-flow-atom-link-quotes',
  date: '2027-01-02',
  title: {
    en: 'New items from every Atom feed come with their link',
    es: 'Los ítems nuevos de cualquier feed Atom llegan con su link',
    pt: 'Os itens novos de qualquer feed Atom chegam com o link',
  },
  items: [
    {
      product: 'flow',
      en: 'In the New items trigger, feeds that write their links with single quotes arrived with an empty link. Now the link comes through in every feed.',
      es: 'En el disparador Ítems nuevos, los feeds que escriben sus links entre comillas simples llegaban con el link vacío. Ahora el link llega en todos los feeds.',
      pt: 'No gatilho Itens novos, os feeds que escrevem os links entre aspas simples chegavam com o link vazio. Agora o link chega em todos os feeds.',
    },
  ],
} satisfies ChangelogEntry;
