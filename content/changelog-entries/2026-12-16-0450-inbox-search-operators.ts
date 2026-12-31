import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-0450-inbox-search-operators',
  date: '2026-12-16',
  title: {
    en: 'Inbox: email search filters like Superhuman',
    es: 'Inbox: filtros de búsqueda de correo como en Superhuman',
    pt: 'Inbox: filtros de busca de e-mail como no Superhuman',
  },
  items: [
    {
      product: 'inbox',
      en: 'Search takes the email filters of Superhuman and Gmail: to: (To or Cc, and in WhatsApp what you sent to that chat), cc:, subject:, filename:, has:attachment, is:unread and is:starred. They combine with words and with from:, in:, has:, before: and after:. The chat list now applies the filters too: it shows only the chats with a message that matches all of them.',
      es: 'La búsqueda toma los filtros de correo de Superhuman y Gmail: to: (Para o Cc, y en WhatsApp lo que mandaste a ese chat), cc:, subject:, filename:, has:attachment, is:unread e is:starred. Se combinan con palabras y con from:, in:, has:, before: y after:. La lista de chats ahora también aplica los filtros: muestra solo los chats con algún mensaje que los cumple todos.',
      pt: 'A busca aceita os filtros de e-mail do Superhuman e do Gmail: to: (Para ou Cc, e no WhatsApp o que você mandou para essa conversa), cc:, subject:, filename:, has:attachment, is:unread e is:starred. Eles se combinam com palavras e com from:, in:, has:, before: e after:. A lista de conversas agora também aplica os filtros: mostra só as conversas com alguma mensagem que cumpre todos.',
    },
  ],
} satisfies ChangelogEntry;
