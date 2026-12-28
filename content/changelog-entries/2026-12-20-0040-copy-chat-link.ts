import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-0040-copy-chat-link',
  date: '2026-12-20',
  title: {
    en: 'Lines and Inbox: Copy link to chat',
    es: 'Lines e Inbox: copiar link al chat',
    pt: 'Lines e Inbox: copiar link da conversa',
  },
  items: [
    {
      product: 'groups',
      en: 'Like Front and Missive, the right-click menu of a chat and the menu of the open chat have Copy link to chat, to paste it in a note, a task or a message to someone on the team. The link opens that chat for anyone with access to it.',
      es: 'Como en Front y Missive, el menú de clic derecho de un chat y el menú del chat abierto tienen Copiar link al chat, para pegarlo en una nota, una tarea o un mensaje a alguien del equipo. El link abre ese chat para quien tenga acceso.',
      pt: 'Como no Front e no Missive, o menu de clique direito de uma conversa e o menu da conversa aberta têm Copiar link da conversa, para colar numa nota, numa tarefa ou numa mensagem para alguém da equipe. O link abre essa conversa para quem tem acesso.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox: Copy link to chat in the right-click menu of a chat or email and in the menu of an open WhatsApp chat.',
      es: 'Lo mismo en Inbox: Copiar link al chat en el menú de clic derecho de un chat o correo y en el menú de un chat de WhatsApp abierto.',
      pt: 'O mesmo no Inbox: Copiar link da conversa no menu de clique direito de uma conversa ou e-mail e no menu de uma conversa do WhatsApp aberta.',
    },
  ],
} satisfies ChangelogEntry;
