import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-1858-lines-list-sooner',
  date: '2026-12-15',
  title: {
    en: 'Lines: the chat list shows up sooner, above all on a phone',
    es: 'Lines: la lista de chats aparece antes, sobre todo en el celular',
    pt: 'Lines: a lista de conversas aparece antes, principalmente no celular',
  },
  items: [
    {
      product: 'groups',
      en: 'When you open Lines, the first page of your chats is requested as soon as the page arrives, while the browser is still loading the app, instead of after. On a phone, where loading the app takes longest, the list appears without that wait.',
      es: 'Al abrir Lines, la primera página de tus chats se pide apenas llega la página, mientras el navegador todavía carga la app, y no después. En el celular, donde cargar la app es lo que más tarda, la lista aparece sin esa espera.',
      pt: 'Ao abrir o Lines, a primeira página das suas conversas é pedida assim que a página chega, enquanto o navegador ainda carrega o app, e não depois. No celular, onde carregar o app é o que mais demora, a lista aparece sem essa espera.',
    },
  ],
} satisfies ChangelogEntry;
