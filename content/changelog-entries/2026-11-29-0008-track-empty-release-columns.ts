import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-track-empty-release-columns',
  date: '2026-11-29',
  title: {
    en: 'Track: empty releases are board columns',
    es: 'Track: los releases vacíos son columnas del tablero',
    pt: 'Track: releases vazios são colunas do quadro',
  },
  items: [
    {
      product: 'track',
      en: 'Grouped by Release, the board shows every release that is not released yet as a column, even with no issues, so you can drop issues onto a new release. "No release" is always there to take issues out. In a list, the same groups show when Show empty groups is on.',
      es: 'Agrupado por Release, el tablero muestra como columna cada release que todavía no se publicó, aunque no tenga issues, así podés soltar issues en un release nuevo. "Sin release" está siempre para sacarlos. En una lista, los mismos grupos aparecen con Mostrar grupos vacíos.',
      pt: 'Agrupado por Release, o quadro mostra como coluna cada release que ainda não foi publicado, mesmo sem issues, para você soltar issues em um release novo. "Sem release" está sempre lá para tirá-los. Em uma lista, os mesmos grupos aparecem com Mostrar grupos vazios.',
    },
  ],
} satisfies ChangelogEntry;
