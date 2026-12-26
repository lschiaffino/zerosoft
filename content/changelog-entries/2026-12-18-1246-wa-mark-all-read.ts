import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-1246-wa-mark-all-read',
  date: '2026-12-18',
  title: {
    en: 'Lines and Inbox: mark all as read',
    es: 'Lines e Inbox: marcar todo como leído',
    pt: 'Lines e Inbox: marcar tudo como lido',
  },
  items: [
    {
      product: 'groups',
      en: 'Like Mark all as read in WhatsApp Web, the Unread tab now has a button that marks every unread chat in the list as read, not only the ones loaded on screen. It keeps the line, folder and filters you picked, and Undo leaves them unread again.',
      es: 'Como Marcar todo como leído de WhatsApp Web, la pestaña No leídos ahora tiene un botón que marca como leídos todos los chats sin leer de la lista, no solo los que se cargaron en pantalla. Respeta la línea, la carpeta y los filtros que elegiste, y Deshacer los vuelve a dejar sin leer.',
      pt: 'Como Marcar tudo como lido do WhatsApp Web, a aba Não lidas agora tem um botão que marca como lidas todas as conversas não lidas da lista, não só as carregadas na tela. Respeita a linha, a pasta e os filtros escolhidos, e Desfazer as deixa não lidas de novo.',
    },
    {
      product: 'inbox',
      en: 'The Unread view has Mark all as read: every unread chat and email in the view, with Undo. The same as in Lines.',
      es: 'La vista No leídos tiene Marcar todo como leído: todos los chats y correos sin leer de la vista, con Deshacer. Lo mismo que en Lines.',
      pt: 'A visão Não lidos tem Marcar tudo como lido: todas as conversas e e-mails não lidos da visão, com Desfazer. O mesmo que no Lines.',
    },
  ],
} satisfies ChangelogEntry;
