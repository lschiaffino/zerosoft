import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-2019-lines-numbers-table',
  date: '2026-12-14',
  title: {
    en: 'Lines: the Numbers table, one row per line, with search, sorting and rename in place',
    es: 'Lines: la tabla de Números, una fila por línea, con búsqueda, orden y cambio de nombre en el lugar',
    pt: 'Lines: a tabela de Números, uma linha por número, com busca, ordenação e renomear no lugar',
  },
  items: [
    {
      product: 'groups',
      en: 'In Settings › Numbers, each line is a single row (name, number, owner, status, last message, open chats) and the header stays in place while the table scrolls. Search by name, number, status or owner, and sort by any column. Rename a line in its row (Enter or clicking away saves, Esc cancels) and, as an admin, pick its owner there. Click a row, or press Enter on it, to open its details: status and since when, warnings, the history its connection brings, color, group and actions. The note about WhatsApp history shows once under the table, and warnings like archiving not syncing are an icon in the row with the full text in the details. Arrow keys move between rows.',
      es: 'En Ajustes › Números, cada línea es una sola fila (nombre, número, dueño, estado, último mensaje, chats abiertos) y la cabecera queda fija mientras la tabla scrollea. Buscá por nombre, número, estado o dueño, y ordená por cualquier columna. Cambiale el nombre a una línea en su fila (Enter o salir del campo guarda, Esc cancela) y, si sos admin, elegí ahí su dueño. Hacé clic en una fila, o Enter, para abrir su detalle: estado y desde cuándo, avisos, el historial que trae su conexión, color, grupo y acciones. La nota sobre el historial de WhatsApp aparece una vez debajo de la tabla, y avisos como el archivado que no sincroniza son un ícono en la fila con el texto completo en el detalle. Las flechas pasan de una fila a otra.',
      pt: 'Em Configurações › Números, cada linha ocupa uma só fileira (nome, número, dono, status, última mensagem, conversas abertas) e o cabeçalho fica fixo enquanto a tabela rola. Busque por nome, número, status ou dono, e ordene por qualquer coluna. Renomeie uma linha na própria fileira (Enter ou sair do campo salva, Esc cancela) e, se você for admin, escolha ali o dono. Clique em uma fileira, ou aperte Enter, para abrir os detalhes: status e desde quando, avisos, o histórico que a conexão traz, cor, grupo e ações. A nota sobre o histórico do WhatsApp aparece uma vez abaixo da tabela, e avisos como o arquivamento que não sincroniza viram um ícone na fileira com o texto completo nos detalhes. As setas passam de uma fileira para outra.',
    },
    {
      product: 'inbox',
      en: 'In Inbox settings, each WhatsApp number shows its status as a dot and a word, the privacy note shows once instead of on every number, and the archiving warning is one line you can open for the reason and the fix.',
      es: 'En los ajustes de Inbox, cada número de WhatsApp muestra su estado con un punto y una palabra, la nota de privacidad aparece una vez en lugar de en cada número, y el aviso del archivado es una línea que podés abrir para ver el porqué y cómo arreglarlo.',
      pt: 'Nas configurações do Inbox, cada número de WhatsApp mostra o status com um ponto e uma palavra, a nota de privacidade aparece uma vez em vez de em cada número, e o aviso do arquivamento é uma linha que você pode abrir para ver o motivo e como resolver.',
    },
  ],
} satisfies ChangelogEntry;
