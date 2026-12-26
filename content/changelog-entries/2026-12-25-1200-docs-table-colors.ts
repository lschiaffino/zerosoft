import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1200-docs-table-colors',
  date: '2026-12-25',
  title: {
    en: 'Docs: background colors for table cells, rows and columns',
    es: 'Docs: colores de fondo para celdas, filas y columnas de una tabla',
    pt: 'Docs: cores de fundo para células, linhas e colunas de uma tabela',
  },
  items: [
    {
      product: 'docs',
      en: 'The table options menu now has a Background section: choose whether it applies to the cell, the row or the column and pick one of nine colors, or remove it. The color travels with the row or column when you move or duplicate it, a new row takes the color of the columns that are fully painted, and the published page and the HTML export show the same colors.',
      es: 'El menú de opciones de la tabla ahora tiene una sección Fondo: elegí si va en la celda, en la fila o en la columna y uno de nueve colores, o sacalo. El color viaja con la fila o la columna cuando la movés o la duplicás, una fila nueva toma el color de las columnas pintadas enteras, y la página publicada y el export a HTML muestran los mismos colores.',
      pt: 'O menu de opções da tabela agora tem uma seção Fundo: escolha se vale para a célula, a linha ou a coluna e uma de nove cores, ou remova. A cor acompanha a linha ou a coluna quando você move ou duplica, uma linha nova recebe a cor das colunas pintadas por inteiro, e a página publicada e a exportação em HTML mostram as mesmas cores.',
    },
    {
      product: 'docs',
      en: 'Fixed: text colors and block backgrounds were missing on published pages. The public page now shows them like the editor does.',
      es: 'Arreglado: en las páginas publicadas faltaban los colores de texto y los fondos de bloque. La página pública ahora los muestra igual que el editor.',
      pt: 'Corrigido: nas páginas publicadas faltavam as cores de texto e os fundos de bloco. A página pública agora mostra tudo como o editor.',
    },
  ],
} satisfies ChangelogEntry;
