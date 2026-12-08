import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-1720-empty-compact-no-slab',
  date: '2026-12-08',
  title: {
    en: 'Inbox and Lines: empty lists without a dark slab',
    es: 'Inbox y Lines: listas vacías sin la placa oscura',
    pt: 'Inbox e Lines: listas vazias sem a placa escura',
  },
  items: [
    {
      product: 'inbox',
      en: 'In dark mode, an empty view of the list (Snoozed, a folder, a search with no results) showed its text on a darker box glued to the edge. The text now sits on the list itself, like the rest of the rows. The same goes for short empty notes inside panels in every app.',
      es: 'En modo oscuro, una vista vacía de la lista (Pospuestos, una carpeta, una búsqueda sin resultados) mostraba el texto sobre una caja más oscura pegada al borde. Ahora el texto va sobre la lista misma, como el resto de las filas. Lo mismo pasa con los avisos cortos de vacío dentro de los paneles de todas las apps.',
      pt: 'No modo escuro, uma visão vazia da lista (Adiados, uma pasta, uma busca sem resultados) mostrava o texto sobre uma caixa mais escura colada na borda. Agora o texto fica sobre a própria lista, como o resto das linhas. O mesmo vale para os avisos curtos de vazio dentro dos painéis de todos os apps.',
    },
  ],
} satisfies ChangelogEntry;
