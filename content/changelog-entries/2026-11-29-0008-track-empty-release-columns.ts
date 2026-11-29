import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-track-empty-release-columns',
  date: '2026-11-29',
  title: {
    en: 'Track: releases not released yet are board columns, even empty',
    es: 'Track: los releases sin publicar son columnas del tablero, aunque estén vacíos',
    pt: 'Track: releases não publicados são colunas do quadro, mesmo vazios',
  },
  items: [
    {
      product: 'track',
      en: 'Grouped by Release, the board shows every release of the teams in the view that is not released yet as a column, even with no issues, so you can drop issues onto a new release. "No release" is always there to take issues out. In a list, the same groups show when Show empty groups is on. With several teams, each release shows its team.',
      es: 'Agrupado por Release, el tablero muestra como columna cada release de los teams de la vista que todavía no se publicó, aunque no tenga issues, así podés soltar issues en un release nuevo. "Sin release" está siempre para sacarlos. En una lista, los mismos grupos aparecen con Mostrar grupos vacíos. Con varios teams, cada release muestra su team.',
      pt: 'Agrupado por Release, o quadro mostra como coluna cada release dos teams da visualização que ainda não foi publicado, mesmo sem issues, para você soltar issues em um release novo. "Sem release" está sempre lá para tirá-los. Em uma lista, os mesmos grupos aparecem com Mostrar grupos vazios. Com vários teams, cada release mostra seu team.',
    },
  ],
} satisfies ChangelogEntry;
