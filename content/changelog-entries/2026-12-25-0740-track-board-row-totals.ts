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
      en: 'On a board split into rows with more than 100 issues, each row now shows how many issues it really has, not only the ones loaded so far, and a "Load more" button under the rows brings the rest. Before, a board with rows had no way to load past the first 100.',
      es: 'En un tablero dividido en filas con más de 100 issues, cada fila ahora muestra cuántos issues tiene de verdad, no solo los cargados hasta el momento, y un botón "Cargar más" debajo de las filas trae el resto. Antes, un tablero con filas no tenía cómo cargar más allá de los primeros 100.',
      pt: 'Em um board dividido em linhas com mais de 100 issues, cada linha agora mostra quantos issues realmente tem, não só os carregados até o momento, e um botão "Carregar mais" abaixo das linhas traz o restante. Antes, um board com linhas não tinha como carregar além dos primeiros 100.',
    },
  ],
} satisfies ChangelogEntry;
