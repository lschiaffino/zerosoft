import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-0740-track-board-row-totals',
  date: '2026-12-25',
  title: {
    en: 'Track: board rows show their real total',
    es: 'Track: las filas del tablero muestran su total real',
    pt: 'Track: as linhas do board mostram o total real',
  },
  items: [
    {
      product: 'track',
      en: 'On a board split into rows with more than 100 issues, each row now shows how many issues it really has, not only the ones loaded so far.',
      es: 'En un tablero dividido en filas con más de 100 issues, cada fila ahora muestra cuántos issues tiene de verdad, no solo los cargados hasta el momento.',
      pt: 'Em um board dividido em linhas com mais de 100 issues, cada linha agora mostra quantos issues realmente tem, não só os carregados até o momento.',
    },
  ],
} satisfies ChangelogEntry;
