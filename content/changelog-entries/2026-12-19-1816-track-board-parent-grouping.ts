import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-1816-track-board-parent-grouping',
  date: '2026-12-19',
  title: {
    en: 'Track: board grouped by parent issue',
    es: 'Track: tablero agrupado por issue padre',
    pt: 'Track: quadro agrupado por issue pai',
  },
  items: [
    {
      product: 'track',
      en: 'In Display, the board can now group by Parent issue, as in Linear: one column per parent with its sub-issues, and No parent issue at the end. Sub-issues show even when Display hides them in the list. Drag a card into a parent column to make it a sub-issue of that parent (⌘Z undoes it), drag it to No parent issue to take it out, or add an issue at the foot of a column to create it as a sub-issue there. As in Linear, this grouping is only on the board; the list keeps Show sub-issues.',
      es: 'En Display, el tablero ahora se puede agrupar por Issue padre, como en Linear: una columna por padre con sus sub-issues, y Sin issue padre al final. Los sub-issues se ven aunque Display los oculte en la lista. Arrastrá una tarjeta a la columna de un padre para volverla su sub-issue (⌘Z lo deshace), llevala a Sin issue padre para sacarla, o agregá un issue al pie de una columna para crearlo como sub-issue de ese padre. Como en Linear, este agrupado está solo en el tablero; la lista sigue con Mostrar sub-issues.',
      pt: 'No Display, o quadro agora pode ser agrupado por Issue pai, como no Linear: uma coluna por pai com os seus sub-issues, e Sem issue pai no fim. Os sub-issues aparecem mesmo quando o Display os esconde na lista. Arraste um cartão para a coluna de um pai para torná-lo sub-issue dele (⌘Z desfaz), leve-o para Sem issue pai para tirá-lo, ou adicione um issue no pé de uma coluna para criá-lo como sub-issue daquele pai. Como no Linear, esse agrupamento fica só no quadro; a lista continua com Mostrar sub-issues.',
    },
  ],
} satisfies ChangelogEntry;
