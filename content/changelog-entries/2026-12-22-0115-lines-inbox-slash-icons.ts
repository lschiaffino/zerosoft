import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-0115-lines-inbox-slash-icons',
  date: '2026-12-22',
  title: {
    en: 'Lines and Inbox: every action in the "/" menu has its icon',
    es: 'Lines e Inbox: cada acción del menú "/" tiene su ícono',
    pt: 'Lines e Inbox: cada ação do menu "/" tem seu ícone',
  },
  items: [
    {
      product: 'groups',
      en: 'In the "/" menu of a chat, /unread (or /read), /label, /translate and /quick-replies now show an icon like the other actions, instead of a loose slash.',
      es: 'En el menú "/" de un chat, marcar como no leído (o leído), etiquetar, traducir y respuestas rápidas ahora muestran un ícono como las demás acciones, en lugar de una barra suelta.',
      pt: 'No menu "/" de uma conversa, marcar como não lida (ou lida), etiquetar, traduzir e respostas rápidas agora mostram um ícone como as outras ações, em vez de uma barra solta.',
    },
    {
      product: 'inbox',
      en: 'In the "/" menu of a chat or email, /unread (or /read), /rename, /spam and /unsubscribe now show an icon like the other actions.',
      es: 'En el menú "/" de un chat o un correo, marcar como no leído (o leído), renombrar, spam y desuscribirse ahora muestran un ícono como las demás acciones.',
      pt: 'No menu "/" de uma conversa ou e-mail, marcar como não lida (ou lida), renomear, spam e cancelar inscrição agora mostram um ícone como as outras ações.',
    },
  ],
} satisfies ChangelogEntry;
