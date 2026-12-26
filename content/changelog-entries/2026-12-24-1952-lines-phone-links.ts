import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-1952-lines-phone-links',
  date: '2026-12-24',
  title: {
    en: 'Lines and Inbox: phone numbers in messages open a chat',
    es: 'Lines e Inbox: los teléfonos de los mensajes abren un chat',
    pt: 'Lines e Inbox: os telefones nas mensagens abrem uma conversa',
  },
  items: [
    {
      product: 'groups',
      en: 'A phone number written in a message now looks like a link, as on WhatsApp Web. Click it for "Chat with" the number, which opens its one to one chat on the same line, or "Copy number". Dates, times, amounts and @mentions stay as plain text.',
      es: 'Un teléfono escrito en un mensaje ahora se ve como un link, como en WhatsApp Web. Un clic ofrece "Chatear con" el número, que abre su chat individual en la misma línea, o "Copiar número". Fechas, horas, importes y @menciones quedan como texto.',
      pt: 'Um telefone escrito em uma mensagem agora aparece como link, como no WhatsApp Web. Um clique oferece "Conversar com" o número, que abre a conversa individual na mesma linha, ou "Copiar número". Datas, horas, valores e @menções continuam como texto.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, a phone number written in a message is a link: "Chat with" opens its chat on the same WhatsApp account, and "Copy number" copies it.',
      es: 'En los chats de WhatsApp, un teléfono escrito en un mensaje es un link: "Chatear con" abre su chat en la misma cuenta de WhatsApp, y "Copiar número" lo copia.',
      pt: 'Nas conversas do WhatsApp, um telefone escrito em uma mensagem é um link: "Conversar com" abre a conversa na mesma conta do WhatsApp, e "Copiar número" copia.',
    },
  ],
} satisfies ChangelogEntry;
