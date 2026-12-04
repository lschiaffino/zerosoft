import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-03-2026-wa-web-shortcuts',
  date: '2026-12-03',
  title: {
    en: 'Lines and Inbox: the WhatsApp Web keyboard shortcuts',
    es: 'Lines e Inbox: los atajos de teclado de WhatsApp Web',
    pt: 'Lines e Inbox: os atalhos de teclado do WhatsApp Web',
  },
  items: [
    {
      product: 'groups',
      en: 'The WhatsApp Web shortcuts work in Lines: Ctrl+Alt+Shift+U for read or unread, P to pin, E to archive, M to mute and F to search in the chat, Ctrl+Alt+/ to search chats, Ctrl+Alt+N for a new chat and Ctrl+Alt+Tab for the next chat (with Shift, the previous one). Like on WhatsApp, they also work while you type a message. On a Mac, Ctrl+Option or Cmd+Ctrl. The list is under "Pick a chat".',
      es: 'Los atajos de WhatsApp Web andan en Lines: Ctrl+Alt+Shift+U para leído o no leído, P para fijar, E para archivar, M para silenciar y F para buscar en el chat, Ctrl+Alt+/ para buscar chats, Ctrl+Alt+N para un chat nuevo y Ctrl+Alt+Tab para el chat siguiente (con Shift, el anterior). Como en WhatsApp, también andan mientras escribís un mensaje. En Mac, Ctrl+Option o Cmd+Ctrl. La lista está en "Elegí un chat".',
      pt: 'Os atalhos do WhatsApp Web funcionam no Lines: Ctrl+Alt+Shift+U para lida ou não lida, P para fixar, E para arquivar, M para silenciar e F para pesquisar na conversa, Ctrl+Alt+/ para pesquisar conversas, Ctrl+Alt+N para uma nova conversa e Ctrl+Alt+Tab para a próxima conversa (com Shift, a anterior). Como no WhatsApp, também funcionam enquanto você digita uma mensagem. No Mac, Ctrl+Option ou Cmd+Ctrl. A lista fica em "Escolha uma conversa".',
    },
    {
      product: 'inbox',
      en: 'The same WhatsApp Web shortcuts work in Inbox, on the open chat. Ctrl+Alt+Shift+M mutes for 8 hours, or unmutes. The list is in the shortcuts help (?).',
      es: 'Los mismos atajos de WhatsApp Web andan en Inbox, sobre el chat abierto. Ctrl+Alt+Shift+M silencia 8 horas, o quita el silencio. La lista está en la ayuda de atajos (?).',
      pt: 'Os mesmos atalhos do WhatsApp Web funcionam no Inbox, na conversa aberta. Ctrl+Alt+Shift+M silencia por 8 horas, ou reativa o som. A lista fica na ajuda de atalhos (?).',
    },
  ],
} satisfies ChangelogEntry;
