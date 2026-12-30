import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-1200-lines-merge-same-number',
  date: '2026-12-30',
  title: {
    en: 'Lines: two lines with the same number can be merged',
    es: 'Lines: dos líneas con el mismo número se pueden unir',
    pt: 'Lines: duas linhas com o mesmo número podem ser unidas',
  },
  items: [
    {
      product: 'groups',
      en: 'If a line disconnected and someone scanned the QR on a new line instead of Reconnect, the old chats stayed on the old line and the new ones on the new line. Now Lines offers to merge them: from the notice of the disconnected line in the inbox, or from the dialog when you link the new one. The old line keeps its name, access and settings and takes the connection; the chats of both end up together, without duplicate messages, with their notes, labels and assignments. If either line was restricted, it stays restricted.',
      es: 'Si una línea se desconectaba y alguien escaneaba el QR en una línea nueva en vez de Reconectar, los chats viejos quedaban en la línea vieja y los nuevos en la nueva. Ahora Lines ofrece unirlas: desde el aviso de la línea desconectada en la bandeja, o desde el diálogo al vincular la nueva. La línea de antes se queda con su nombre, su acceso y su configuración y toma la conexión; los chats de las dos quedan juntos, sin mensajes repetidos, con sus notas, etiquetas y asignaciones. Si alguna de las dos era restringida, queda restringida.',
      pt: 'Se uma linha se desconectava e alguém escaneava o QR em uma linha nova em vez de Reconectar, as conversas antigas ficavam na linha antiga e as novas na nova. Agora o Lines oferece uni-las: pelo aviso da linha desconectada na caixa de entrada, ou pelo diálogo ao vincular a nova. A linha de antes fica com seu nome, seu acesso e sua configuração e assume a conexão; as conversas das duas ficam juntas, sem mensagens repetidas, com suas notas, etiquetas e atribuições. Se alguma das duas era restrita, continua restrita.',
    },
    {
      product: 'groups',
      en: 'Importing the message history from Periskope now goes to the connected line when two lines have the same number.',
      es: 'Importar el historial de mensajes de Periskope ahora va a la línea conectada cuando dos líneas tienen el mismo número.',
      pt: 'Importar o histórico de mensagens do Periskope agora vai para a linha conectada quando duas linhas têm o mesmo número.',
    },
  ],
} satisfies ChangelogEntry;
