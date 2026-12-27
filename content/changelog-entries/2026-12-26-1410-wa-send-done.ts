import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-1410-wa-send-done',
  date: '2026-12-26',
  title: {
    en: 'Lines and Inbox: send and close a chat in one step',
    es: 'Lines e Inbox: mandar y cerrar un chat en un solo paso',
    pt: 'Lines e Inbox: enviar e fechar uma conversa de uma vez',
  },
  items: [
    {
      product: 'groups',
      en: 'Like Send and archive in Front: Ctrl+Alt+Enter (⌘⌥Enter on a Mac) in the message field sends the message and closes the chat. The notice has Undo to reopen it. Enter alone still sends and leaves the chat open. It is in the shortcut list.',
      es: 'Como Enviar y archivar de Front: Ctrl+Alt+Enter (⌘⌥Enter en Mac) en el campo del mensaje manda el mensaje y cierra el chat. El aviso trae Deshacer para reabrirlo. Enter solo sigue mandando y deja el chat abierto. Está en la lista de atajos.',
      pt: 'Como Enviar e arquivar do Front: Ctrl+Alt+Enter (⌘⌥Enter no Mac) no campo da mensagem envia a mensagem e fecha a conversa. O aviso traz Desfazer para reabri-la. Enter sozinho continua enviando e deixa a conversa aberta. Está na lista de atalhos.',
    },
    {
      product: 'inbox',
      en: 'The same in WhatsApp chats in Inbox, as it already worked for email: the chat is marked done once the message goes out and leaves the inbox, with Undo.',
      es: 'Lo mismo en los chats de WhatsApp de Inbox, como ya andaba en el correo: el chat se marca hecho cuando el mensaje sale y deja la bandeja, con Deshacer.',
      pt: 'O mesmo nas conversas de WhatsApp do Inbox, como já funcionava no e-mail: a conversa é marcada como feita quando a mensagem sai e deixa a caixa, com Desfazer.',
    },
  ],
} satisfies ChangelogEntry;
