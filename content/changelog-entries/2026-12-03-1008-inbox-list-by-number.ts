import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-03-1008-inbox-list-by-number',
  date: '2026-12-03',
  title: {
    en: 'Inbox: the chat list by WhatsApp number',
    es: 'Inbox: la lista de chats por número de WhatsApp',
    pt: 'Inbox: a lista de conversas por número do WhatsApp',
  },
  items: [
    {
      product: 'inbox',
      en: 'With more than one WhatsApp number, a selector above the list shows the chats of all numbers or of one, like the line selector in Lines. With all numbers, each WhatsApp chat shows the last digits of its number. Your choice stays in this browser, and New chat writes from the number you picked.',
      es: 'Con más de un número de WhatsApp, un selector arriba de la lista muestra los chats de todos los números o de uno, como el selector de línea de Lines. Con todos, cada chat de WhatsApp muestra los últimos dígitos de su número. La elección queda en este navegador, y Chat nuevo escribe desde el número elegido.',
      pt: 'Com mais de um número do WhatsApp, um seletor acima da lista mostra as conversas de todos os números ou de um, como o seletor de linha do Lines. Com todos, cada conversa do WhatsApp mostra os últimos dígitos do seu número. A escolha fica neste navegador, e Nova conversa escreve do número escolhido.',
    },
  ],
} satisfies ChangelogEntry;
