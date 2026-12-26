import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-0130-track-board-rows',
  date: '2026-12-25',
  title: {
    en: 'Track: rows on the board',
    es: 'Track: filas en el tablero',
    pt: 'Track: linhas no board',
  },
  items: [
    {
      product: 'track',
      en: 'The board can now be split into rows: in Display, "Rows" crosses the columns with one row per assignee, priority, cycle, project, team or status. Each row folds, dragging a card to a cell of another row changes both values at once (and one undo brings both back), and an issue created in a cell takes its column and its row. The choice is saved with the view.',
      es: 'El tablero ahora se puede dividir en filas: en Display, "Filas" cruza las columnas con una fila por asignado, prioridad, cycle, project, team o estado. Cada fila se pliega, arrastrar una tarjeta a una celda de otra fila cambia los dos valores a la vez (y un solo deshacer devuelve los dos), y un issue creado en una celda toma su columna y su fila. La elección se guarda con la vista.',
      pt: 'O board agora pode ser dividido em linhas: em Display, "Linhas" cruza as colunas com uma linha por responsável, prioridade, cycle, project, team ou status. Cada linha se recolhe, arrastar um cartão para uma célula de outra linha muda os dois valores de uma vez (e um só desfazer devolve os dois), e um issue criado em uma célula recebe a coluna e a linha. A escolha é salva com a visualização.',
    },
  ],
} satisfies ChangelogEntry;
