import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1817-wa-undo-delete-for-me',
  date: '2026-12-28',
  title: {
    en: 'Lines and Inbox: Undo after Delete for me',
    es: 'Lines e Inbox: Deshacer después de Borrar para mí',
    pt: 'Lines e Inbox: Desfazer depois de Apagar para mim',
  },
  items: [
    {
      product: 'groups',
      en: 'Like WhatsApp, deleting a message for you shows a notice with Undo. Undo brings the message back to its place in the chat, and to the pinned strip if it was pinned. Without Undo it stays deleted for you, and the rest of the team still sees it.',
      es: 'Como WhatsApp, borrar un mensaje para vos muestra un aviso con Deshacer. Deshacer trae el mensaje de vuelta a su lugar en el chat, y a la franja de fijados si estaba fijado. Sin Deshacer queda borrado para vos, y el resto del equipo lo sigue viendo.',
      pt: 'Como no WhatsApp, apagar uma mensagem para você mostra um aviso com Desfazer. Desfazer traz a mensagem de volta ao seu lugar na conversa, e à faixa de fixadas se estava fixada. Sem Desfazer ela fica apagada para você, e o resto da equipe continua vendo.',
    },
    {
      product: 'inbox',
      en: 'The same Undo after Delete for me in WhatsApp chats, for one message or for several selected at once. The Z key undoes it too, like the other undo notices in Inbox.',
      es: 'El mismo Deshacer después de Borrar para mí en los chats de WhatsApp, para un mensaje o para varios elegidos a la vez. La tecla Z también lo deshace, como los otros avisos con Deshacer de Inbox.',
      pt: 'O mesmo Desfazer depois de Apagar para mim nas conversas do WhatsApp, para uma mensagem ou para várias selecionadas de uma vez. A tecla Z também desfaz, como os outros avisos com Desfazer do Inbox.',
    },
  ],
} satisfies ChangelogEntry;
