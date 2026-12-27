import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1930-wa-link-bold-end',
  date: '2026-12-27',
  title: {
    en: 'Lines and Inbox: a link in bold or italics opens the right page',
    es: 'Lines e Inbox: un link en negrita o cursiva abre la página correcta',
    pt: 'Lines e Inbox: um link em negrito ou itálico abre a página certa',
  },
  items: [
    {
      product: 'groups',
      en: 'A link sent in bold, like *https://example.com/promo*, showed a preview card for the address with the "*" at the end, which is often a different page or no card at all. Now the card, the link and the Links tab of the chat info all use the address without the formatting mark. The Links tab also keeps the parentheses that belong to a link, as in Wikipedia addresses.',
      es: 'Un link mandado en negrita, como *https://example.com/promo*, mostraba la tarjeta de la dirección con el "*" al final, que muchas veces es otra página o ninguna. Ahora la tarjeta, el link y la pestaña Links de la info del chat usan la dirección sin la marca de formato. La pestaña Links también conserva los paréntesis que son del link, como en las direcciones de Wikipedia.',
      pt: 'Um link enviado em negrito, como *https://example.com/promo*, mostrava o cartão do endereço com o "*" no final, que muitas vezes é outra página ou nenhuma. Agora o cartão, o link e a aba Links das informações da conversa usam o endereço sem a marca de formatação. A aba Links também mantém os parênteses que fazem parte do link, como nos endereços da Wikipedia.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, a link in bold, italics or strikethrough shows the preview of the right page, and the Links tab of the chat info lists it without the formatting mark and with its own parentheses.',
      es: 'En los chats de WhatsApp, un link en negrita, cursiva o tachado muestra la vista previa de la página correcta, y la pestaña Links de la info del chat lo lista sin la marca de formato y con sus propios paréntesis.',
      pt: 'Nas conversas do WhatsApp, um link em negrito, itálico ou tachado mostra a prévia da página certa, e a aba Links das informações da conversa o lista sem a marca de formatação e com os próprios parênteses.',
    },
  ],
} satisfies ChangelogEntry;
