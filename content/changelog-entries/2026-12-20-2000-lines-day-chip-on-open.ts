import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-2000-lines-day-chip-on-open',
  date: '2026-12-20',
  title: {
    en: 'Lines and Inbox: opening a chat no longer leaves the date on top of the messages',
    es: 'Lines e Inbox: abrir un chat ya no deja la fecha encima de los mensajes',
    pt: 'Lines e Inbox: abrir uma conversa não deixa mais a data em cima das mensagens',
  },
  items: [
    {
      product: 'groups',
      en: 'When a chat opened, the date that stays on top while you scroll ("Today", "Yesterday") covered the first visible message for a second and a half, on a phone right over its text. Now it shows only while you scroll the conversation yourself, with the mouse wheel, a finger, the keyboard or the scrollbar, as in WhatsApp Web. A photo that finishes loading or a new message that arrives does not bring it up either.',
      es: 'Al abrir un chat, la fecha que queda fija arriba mientras desplazás ("Hoy", "Ayer") tapaba el primer mensaje a la vista durante un segundo y medio, en el teléfono justo encima de su texto. Ahora se ve solo cuando desplazás la conversación vos, con la rueda del mouse, el dedo, el teclado o la barra, como en WhatsApp Web. Una foto que termina de cargar o un mensaje que llega tampoco la muestran.',
      pt: 'Ao abrir uma conversa, a data que fica fixa no topo enquanto você rola ("Hoje", "Ontem") cobria a primeira mensagem visível por um segundo e meio, no celular bem em cima do texto. Agora ela aparece só quando você mesmo rola a conversa, com a roda do mouse, o dedo, o teclado ou a barra, como no WhatsApp Web. Uma foto que termina de carregar ou uma mensagem que chega também não a mostram.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox WhatsApp chats: the date on top shows only while you scroll, not when a chat opens.',
      es: 'Lo mismo en los chats de WhatsApp de Inbox: la fecha de arriba se ve solo mientras desplazás, no al abrir un chat.',
      pt: 'O mesmo nas conversas de WhatsApp do Inbox: a data no topo aparece só enquanto você rola, não ao abrir uma conversa.',
    },
  ],
} satisfies ChangelogEntry;
