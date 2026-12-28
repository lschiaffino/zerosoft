import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-0600-search-hint-touch',
  date: '2026-12-21',
  title: {
    en: 'Lines and Inbox: the search field on a phone just says Search',
    es: 'Lines e Inbox: en el teléfono, el campo de búsqueda dice solo Buscar',
    pt: 'Lines e Inbox: no celular, o campo de busca diz só Buscar',
  },
  items: [
    {
      product: 'groups',
      en: 'On a phone or tablet the chat list search field no longer shows the "/" keyboard shortcut, which only works with a keyboard. On a computer it still does.',
      es: 'En el teléfono o la tablet, el campo de búsqueda de la lista de chats ya no muestra el atajo "/", que solo sirve con teclado. En la computadora sigue.',
      pt: 'No celular ou no tablet, o campo de busca da lista de conversas não mostra mais o atalho "/", que só funciona com teclado. No computador continua.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox: on a touch screen the search field says just Search.',
      es: 'Lo mismo en Inbox: en una pantalla táctil el campo de búsqueda dice solo Buscar.',
      pt: 'O mesmo no Inbox: numa tela de toque o campo de busca diz só Buscar.',
    },
  ],
} satisfies ChangelogEntry;
