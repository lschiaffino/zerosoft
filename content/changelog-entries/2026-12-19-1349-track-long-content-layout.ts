import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-1349-track-long-content-layout',
  date: '2026-12-19',
  title: {
    en: 'Track: long names and titles stay in place',
    es: 'Track: nombres y títulos largos quedan en su lugar',
    pt: 'Track: nomes e títulos longos ficam no lugar',
  },
  items: [
    {
      product: 'track',
      en: 'Fixes from a QA pass over Track. On the phone, an issue in a project with a long name no longer pushes the page sideways: the project chip ends in an ellipsis. In the list, labels that do not fit drop out whole instead of being cut in half, and the cycle column no longer shrinks and gets cut. On the board, a title with a long word without spaces wraps inside its card, and the column menu no longer covers the issue count. The issue title is measured again when fonts load or the page changes width, so a two-line title no longer shows only its first line.',
      es: 'Arreglos de una pasada de QA por Track. En el teléfono, un issue de un project con nombre largo ya no corre la página de costado: el chip del project termina en puntos. En la lista, las etiquetas que no entran se van enteras en vez de quedar cortadas por la mitad, y la columna del cycle ya no se encoge ni se corta. En el tablero, un título con una palabra larga sin espacios se corta dentro de su tarjeta, y el menú de la columna ya no tapa la cantidad de issues. El título del issue se vuelve a medir cuando cargan las fuentes o cambia el ancho, así un título de dos renglones ya no muestra solo el primero.',
      pt: 'Correções de uma revisão de QA do Track. No celular, um issue de um project com nome longo não empurra mais a página para o lado: o chip do project termina em reticências. Na lista, as etiquetas que não cabem saem inteiras em vez de ficarem cortadas ao meio, e a coluna do cycle não encolhe nem é cortada. No quadro, um título com uma palavra longa sem espaços quebra dentro do cartão, e o menu da coluna não cobre mais a contagem de issues. O título do issue é medido de novo quando as fontes carregam ou a largura muda, então um título de duas linhas não mostra mais só a primeira.',
    },
  ],
} satisfies ChangelogEntry;
