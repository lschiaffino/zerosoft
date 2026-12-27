import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-0131-wa-starred-all',
  date: '2026-12-18',
  title: {
    en: 'Lines and Inbox: starred messages from every chat',
    es: 'Lines e Inbox: mensajes destacados de todos los chats',
    pt: 'Lines e Inbox: mensagens favoritas de todas as conversas',
  },
  items: [
    {
      product: 'groups',
      en: 'Like Starred messages in WhatsApp Web, the star next to the chat list search now opens the messages you starred in any chat, newest first. Filter them by text, chat or sender, click one to open its chat right at that message, or unstar it from the list. You only see the starred messages of the lines and chats you can see.',
      es: 'Como Mensajes destacados de WhatsApp Web, la estrella junto al buscador de la lista de chats ahora abre los mensajes que destacaste en cualquier chat, lo más nuevo primero. Filtralos por texto, chat o remitente, hacé clic en uno para abrir su chat justo en ese mensaje o quitale el destacado desde la lista. Solo ves los destacados de las líneas y chats que podés ver.',
      pt: 'Como Mensagens favoritas do WhatsApp Web, a estrela ao lado da busca da lista de conversas agora abre as mensagens que você favoritou em qualquer conversa, as mais novas primeiro. Filtre por texto, conversa ou remetente, clique em uma para abrir a conversa bem nessa mensagem ou desfavorite pela lista. Você só vê as favoritas das linhas e conversas que pode ver.',
    },
    {
      product: 'inbox',
      en: 'The star next to the search opens the messages you starred in any WhatsApp chat, the last starred first. Click one to open its chat at that message, or unstar it from the list. The same as in Lines.',
      es: 'La estrella junto al buscador abre los mensajes que destacaste en cualquier chat de WhatsApp, lo último destacado primero. Hacé clic en uno para abrir su chat en ese mensaje o quitale el destacado desde la lista. Lo mismo que en Lines.',
      pt: 'A estrela ao lado da busca abre as mensagens que você favoritou em qualquer conversa do WhatsApp, a última favoritada primeiro. Clique em uma para abrir a conversa nessa mensagem ou desfavorite pela lista. O mesmo que no Lines.',
    },
  ],
} satisfies ChangelogEntry;
