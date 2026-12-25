import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-2300-docs-table-drag',
  date: '2026-12-24',
  title: {
    en: 'Docs: drag table rows and columns to move them',
    es: 'Docs: arrastrar filas y columnas de una tabla para moverlas',
    pt: 'Docs: arrastar linhas e colunas de uma tabela para movê-las',
  },
  items: [
    {
      product: 'docs',
      en: 'Each table row now has a small handle on its left edge and each column one on its top edge. They show when the pointer is over the row or column, or when you are writing in it. Drag a handle to move the row or the column: a line shows where it will land, a column keeps its width, and Esc lets go without moving anything. With the keyboard, moving is still in the table options menu.',
      es: 'Cada fila de una tabla ahora tiene un asa chica en su borde izquierdo y cada columna una en su borde de arriba. Aparecen cuando el puntero pasa por la fila o la columna, o cuando estás escribiendo en ella. Arrastrá el asa para mover la fila o la columna: una línea muestra dónde va a quedar, la columna conserva su ancho y Esc suelta sin mover nada. Con el teclado, mover sigue estando en el menú de opciones de la tabla.',
      pt: 'Cada linha de uma tabela agora tem uma pequena alça na borda esquerda e cada coluna uma na borda de cima. Elas aparecem quando o ponteiro passa pela linha ou pela coluna, ou quando você está escrevendo nela. Arraste a alça para mover a linha ou a coluna: uma linha mostra onde ela vai ficar, a coluna mantém a largura e Esc solta sem mover nada. Com o teclado, mover continua no menu de opções da tabela.',
    },
  ],
} satisfies ChangelogEntry;
