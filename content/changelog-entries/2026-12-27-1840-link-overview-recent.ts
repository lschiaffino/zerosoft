import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1840-link-overview-recent',
  date: '2026-12-27',
  title: {
    en: 'Link: tidier Recent panel in the overview',
    es: 'Link: el panel Recientes del resumen, más prolijo',
    pt: 'Link: o painel Recentes da visão geral, mais organizado',
  },
  items: [
    {
      product: 'link',
      en: 'Recent in Link › Overview shows short links and destinations without "https://", like the list and the link page. "View all" lines up with the panel title, the empty state is aligned to the left, and on a phone the click count sits on the right edge.',
      es: 'Recientes en Link › Resumen muestra los links cortos y los destinos sin "https://", como la lista y la página del link. "Ver todos" queda a la altura del título del panel, el estado vacío va alineado a la izquierda y en el celular los clics quedan contra el borde derecho.',
      pt: 'Recentes em Link › Visão geral mostra os links curtos e os destinos sem "https://", como a lista e a página do link. "Ver todos" fica na altura do título do painel, o estado vazio fica alinhado à esquerda e no celular os cliques ficam na borda direita.',
    },
  ],
} satisfies ChangelogEntry;
