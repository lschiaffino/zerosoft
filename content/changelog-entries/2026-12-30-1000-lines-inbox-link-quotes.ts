import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-1000-lines-inbox-link-quotes',
  date: '2026-12-30',
  title: {
    en: 'Lines and Inbox: links in quotes open the right page',
    es: 'Lines e Inbox: los links entre comillas abren la página correcta',
    pt: 'Lines e Inbox: links entre aspas abrem a página certa',
  },
  items: [
    {
      product: 'groups',
      en: 'A link between curly quotes, like the ones an iPhone types (“…”, ‘…’), or between «…», no longer takes the closing quote with it. Before, it opened an address ending in ” that didn’t exist. A link that ends in "…" is fixed the same way. The link preview and the Links tab of the chat info use the same link.',
      es: 'Un link entre comillas tipográficas, como las que escribe el iPhone (“…”, ‘…’), o entre «…», ya no se lleva la comilla de cierre. Antes abría una dirección terminada en ” que no existía. Lo mismo con un link que termina en "…". La vista previa y la pestaña Links de la info del chat usan el mismo link.',
      pt: 'Um link entre aspas tipográficas, como as que o iPhone digita (“…”, ‘…’), ou entre «…», não leva mais a aspa de fechamento junto. Antes abria um endereço terminado em ” que não existia. O mesmo vale para um link que termina em "…". A prévia e a aba Links das informações da conversa usam o mesmo link.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, a link between curly quotes or «…» opens the page without the closing quote, and its preview shows that page.',
      es: 'En los chats de WhatsApp, un link entre comillas tipográficas o «…» abre la página sin la comilla de cierre, y su vista previa muestra esa página.',
      pt: 'Nas conversas do WhatsApp, um link entre aspas tipográficas ou «…» abre a página sem a aspa de fechamento, e a prévia mostra essa página.',
    },
  ],
} satisfies ChangelogEntry;
