import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-2111-track-favorite-labels',
  date: '2026-12-22',
  title: {
    en: 'Track: a page for each label, and favorite labels',
    es: 'Track: una página por label, y labels favoritos',
    pt: 'Track: uma página para cada label, e labels favoritos',
  },
  items: [
    {
      product: 'track',
      en: 'Each label now has its own page with every issue that carries it, as in Linear, with the same filters, grouping and board as the other lists. For a label group, it shows the issues with any label in the group. Open it from the issue count next to the label in Track settings. The star at the top adds the label to Favorites in the sidebar, and a new issue created from the page gets the label.',
      es: 'Cada label ahora tiene su página con todos los issues que lo llevan, como en Linear, con los mismos filtros, agrupado y tablero que las otras listas. En un grupo de labels muestra los issues con cualquier label del grupo. Se abre desde el número de issues al lado del label en Ajustes de Track. La estrella de arriba suma el label a Favoritos en el sidebar, y un issue nuevo creado desde la página lleva el label.',
      pt: 'Cada label agora tem a sua página com todos os issues que o levam, como no Linear, com os mesmos filtros, agrupamento e quadro das outras listas. Num grupo de labels mostra os issues com qualquer label do grupo. Ela abre pelo número de issues ao lado do label nas Configurações do Track. A estrela no topo adiciona o label aos Favoritos na barra lateral, e um issue novo criado pela página leva o label.',
    },
  ],
} satisfies ChangelogEntry;
