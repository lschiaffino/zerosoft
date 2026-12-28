import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-inbox-unread-separator',
  date: '2026-12-10',
  title: {
    en: 'Inbox opens a WhatsApp chat at your first unread message',
    es: 'Inbox abre un chat de WhatsApp en tu primer mensaje sin leer',
    pt: 'O Inbox abre uma conversa do WhatsApp na sua primeira mensagem não lida',
  },
  items: [
    {
      product: 'inbox',
      en: 'Like WhatsApp and Lines, a chat with unread messages shows "N unread messages" before the first one. When they do not fit on the screen, the chat opens there instead of at the bottom, so you read them in order. While you read further up, the button to go to the latest message shows how many new messages arrived.',
      es: 'Como en WhatsApp y en Lines, un chat con mensajes sin leer muestra "N mensajes sin leer" antes del primero. Si no entran en pantalla, el chat se abre ahí y no abajo de todo, así los leés en orden. Mientras leés más arriba, el botón para ir al último mensaje muestra cuántos mensajes nuevos llegaron.',
      pt: 'Como no WhatsApp e no Lines, uma conversa com mensagens não lidas mostra "N mensagens não lidas" antes da primeira. Se elas não cabem na tela, a conversa abre ali e não no final, para você ler em ordem. Enquanto você lê mais acima, o botão para ir à última mensagem mostra quantas mensagens novas chegaram.',
    },
  ],
} satisfies ChangelogEntry;
