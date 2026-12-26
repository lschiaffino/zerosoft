import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1400-docs-search-filters',
  date: '2026-12-25',
  title: {
    en: 'Docs: filters and sort order in page search',
    es: 'Docs: filtros y orden en la búsqueda de páginas',
    pt: 'Docs: filtros e ordem na busca de páginas',
  },
  items: [
    {
      product: 'docs',
      en: 'Page search (⌘P) now has filters under the search box: when the page was last edited, which teamspace it is in, and titles only. You can also sort the results by best match, last edited or created date. Filters only narrow what you can already open.',
      es: 'La búsqueda de páginas (⌘P) ahora tiene filtros debajo del cuadro: cuándo se editó la página por última vez, en qué teamspace está y solo títulos. También podés ordenar los resultados por mejor coincidencia, última edición o fecha de creación. Los filtros solo acotan lo que ya podés abrir.',
      pt: 'A busca de páginas (⌘P) agora tem filtros abaixo da caixa: quando a página foi editada pela última vez, em qual teamspace está e só títulos. Você também pode ordenar os resultados por melhor correspondência, última edição ou data de criação. Os filtros só restringem o que você já pode abrir.',
    },
  ],
} satisfies ChangelogEntry;
