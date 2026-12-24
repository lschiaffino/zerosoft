import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-1520-docs-table-move-duplicate',
  date: '2026-12-24',
  title: {
    en: 'Docs: move and duplicate table rows and columns',
    es: 'Docs: mover y duplicar filas y columnas de una tabla',
    pt: 'Docs: mover e duplicar linhas e colunas de uma tabela',
  },
  items: [
    {
      product: 'docs',
      en: 'The table options menu can now move the row of the active cell up or down and its column left or right. The menu stays open while you move, so several steps take several clicks and nothing else, and a column keeps its width when it moves. The same menu duplicates a row or a column. On a phone the menu scrolls inside itself, so every option is reachable.',
      es: 'El menú de opciones de la tabla ahora mueve la fila de la celda activa hacia arriba o abajo y su columna a la izquierda o a la derecha. El menú queda abierto mientras movés, así que varios pasos son varios clics y nada más, y la columna conserva su ancho al moverse. El mismo menú duplica una fila o una columna. En el teléfono el menú se desplaza por dentro, así que se llega a todas las opciones.',
      pt: 'O menu de opções da tabela agora move a linha da célula ativa para cima ou para baixo e a coluna para a esquerda ou para a direita. O menu fica aberto enquanto você move, então vários passos são vários cliques e nada mais, e a coluna mantém a largura ao ser movida. O mesmo menu duplica uma linha ou uma coluna. No celular o menu rola por dentro, então todas as opções ficam ao alcance.',
    },
  ],
} satisfies ChangelogEntry;
