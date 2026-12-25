import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1030-docs-subpage-move',
  date: '2026-12-25',
  title: {
    en: 'Docs: a moved subpage takes its row to the new page',
    es: 'Docs: una subpágina mudada lleva su fila a la página nueva',
    pt: 'Docs: uma subpágina movida leva sua linha para a nova página',
  },
  items: [
    {
      product: 'docs',
      en: 'When you move a subpage to another page, its row now appears at the end of the new page, besides leaving the old one. You can also move it from the page itself: drag the row of the subpage by its handle and drop it on a page in the sidebar tree.',
      es: 'Cuando mudás una subpágina a otra página, su fila ahora aparece al final de la página nueva, además de irse de la vieja. También podés mudarla desde la página misma: arrastrá la fila de la subpágina de su asa y soltala sobre una página del árbol del costado.',
      pt: 'Quando você move uma subpágina para outra página, a linha dela agora aparece no fim da nova página, além de sair da antiga. Você também pode mover a partir da própria página: arraste a linha da subpágina pela alça e solte sobre uma página na árvore lateral.',
    },
  ],
} satisfies ChangelogEntry;
