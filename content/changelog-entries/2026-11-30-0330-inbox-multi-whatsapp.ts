import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-0330-inbox-multi-whatsapp',
  date: '2026-11-30',
  title: {
    en: 'Inbox: up to three WhatsApp numbers',
    es: 'Inbox: hasta tres números de WhatsApp',
    pt: 'Inbox: até três números do WhatsApp',
  },
  items: [
    {
      product: 'inbox',
      en: 'Link another number in Inbox settings, up to three, each with its own QR code and its own card to sync again, unlink or remove it. Their chats share one list, and New chat and New message ask which number to write from, like Lines.',
      es: 'Vinculá otro número en Ajustes de Inbox, hasta tres, cada uno con su QR y su tarjeta para volver a sincronizar, desvincular o quitarlo. Sus chats comparten la lista, y Chat nuevo y Mensaje nuevo preguntan desde qué número escribir, como en Lines.',
      pt: 'Vincule outro número nos Ajustes do Inbox, até três, cada um com seu QR e seu cartão para sincronizar de novo, desvincular ou remover. As conversas deles ficam na mesma lista, e Nova conversa e Nova mensagem perguntam de qual número escrever, como no Lines.',
    },
  ],
} satisfies ChangelogEntry;
