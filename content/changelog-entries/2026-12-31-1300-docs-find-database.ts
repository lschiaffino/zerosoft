import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-1300-docs-find-database',
  date: '2026-12-31',
  title: {
    en: 'Docs: Cmd+F finds rows inside databases',
    es: 'Docs: Cmd+F encuentra filas adentro de las bases',
    pt: 'Docs: Cmd+F encontra linhas dentro dos bancos',
  },
  items: [
    {
      product: 'docs',
      en: 'The find bar (Cmd+F) now also matches what the rows of a database show in the open view: table cells, board and gallery cards, list and calendar items, and timeline rows. Enter steps to them like any other match and scrolls the table sideways if needed. Switching views or loading more rows counts again. Replace still changes only the page text, not database rows.',
      es: 'La barra de buscar (Cmd+F) ahora también encuentra lo que muestran las filas de una base en la vista abierta: celdas de la tabla, tarjetas del board y la galería, ítems de la lista y el calendario, y filas de la timeline. Con Enter llegás a ellas como a cualquier otra coincidencia, y la tabla se corre de costado si hace falta. Si cambiás de vista o cargás más filas, vuelve a contar. Reemplazar sigue cambiando solo el texto de la página, no las filas de las bases.',
      pt: 'A barra de busca (Cmd+F) agora também encontra o que as linhas de um banco mostram na visualização aberta: células da tabela, cartões do board e da galeria, itens da lista e do calendário e linhas da timeline. Com Enter você chega nelas como em qualquer outra ocorrência, e a tabela rola para o lado se precisar. Ao trocar de visualização ou carregar mais linhas, a contagem é refeita. Substituir continua mudando só o texto da página, não as linhas dos bancos.',
    },
  ],
} satisfies ChangelogEntry;
