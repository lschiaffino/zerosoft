import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-2317-crew-range-notes',
  date: '2026-12-26',
  title: {
    en: 'Crew: notes on a range of lines in the diff',
    es: 'Crew: notas sobre varias líneas del diff',
    pt: 'Crew: notas sobre várias linhas do diff',
  },
  items: [
    {
      product: 'crew',
      en: 'A note in Changes can now cover several lines in a row, like a review comment on GitHub. Shift + click the + of another line, or use "Add the line above" and "Add the line below" in the note (handy on a phone). The note shows under the last line, and the agent gets where the range starts and ends with each line of code. Works on tasks and on workspaces.',
      es: 'Una nota en Cambios ahora puede abarcar varias líneas seguidas, como un comentario de revisión en GitHub. Hacé Shift + clic en el + de otra línea, o usá "Sumar la línea de arriba" y "Sumar la línea de abajo" dentro de la nota (cómodo en el teléfono). La nota queda debajo de la última línea, y al agente le llega dónde empieza y termina el rango con cada línea de código. Anda en tareas y en workspaces.',
      pt: 'Uma nota em Alterações agora pode cobrir várias linhas seguidas, como um comentário de revisão no GitHub. Faça Shift + clique no + de outra linha, ou use "Incluir a linha de cima" e "Incluir a linha de baixo" dentro da nota (prático no celular). A nota fica embaixo da última linha, e o agente recebe onde o intervalo começa e termina com cada linha de código. Funciona em tarefas e em workspaces.',
    },
  ],
} satisfies ChangelogEntry;
