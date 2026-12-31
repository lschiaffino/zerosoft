import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-2315-lines-inbox-link-emoji',
  date: '2026-12-30',
  title: {
    en: 'Lines and Inbox: an emoji right after a link stays out of it',
    es: 'Lines e Inbox: un emoji pegado a un link ya no entra en el link',
    pt: 'Lines e Inbox: um emoji colado num link não entra mais no link',
  },
  items: [
    {
      product: 'groups',
      en: 'A link with an emoji typed right after it, like "example.com/promo🔥", now opens the page without the emoji, as in WhatsApp. Before, the emoji became part of the address and the page didn’t exist. The link preview and the Links tab of the chat info use the same link.',
      es: 'Un link con un emoji escrito justo después, como "example.com/promo🔥", ahora abre la página sin el emoji, como en WhatsApp. Antes el emoji quedaba en la dirección y la página no existía. La vista previa y la pestaña Links de la info del chat usan el mismo link.',
      pt: 'Um link com um emoji digitado logo depois, como "example.com/promo🔥", agora abre a página sem o emoji, como no WhatsApp. Antes o emoji entrava no endereço e a página não existia. A prévia e a aba Links das informações da conversa usam o mesmo link.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, a link with an emoji right after it opens the page without the emoji, and its preview shows that page.',
      es: 'En los chats de WhatsApp, un link con un emoji pegado abre la página sin el emoji, y su vista previa muestra esa página.',
      pt: 'Nas conversas do WhatsApp, um link com um emoji colado abre a página sem o emoji, e a prévia mostra essa página.',
    },
  ],
} satisfies ChangelogEntry;
