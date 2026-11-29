import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-0940-mention-all-both-words',
  date: '2026-11-29',
  title: {
    en: 'Lines and Inbox: @all and @todos work in every language',
    es: 'Lines e Inbox: @all y @todos andan en todos los idiomas',
    pt: 'Lines e Inbox: @all e @todos funcionam em todos os idiomas',
  },
  items: [
    {
      product: 'groups',
      en: 'Typing @todos by hand in a group now mentions everyone even with the app in English, the same as in sends to many chats. The message field and sends to many chats also agree on the rare cases, like a mention right after a Turkish İ.',
      es: 'Escribir @todos a mano en un grupo ahora menciona a todos aunque tengas la app en inglés, igual que en los envíos a varios chats. El campo del mensaje y los envíos a varios chats también coinciden en los casos raros, como una mención justo después de una İ turca.',
      pt: 'Digitar @todos à mão em um grupo agora menciona todo mundo mesmo com o app em inglês, igual aos envios para várias conversas. O campo da mensagem e os envios para várias conversas também concordam nos casos raros, como uma menção logo depois de um İ turco.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox groups.',
      es: 'Lo mismo en los grupos de Inbox.',
      pt: 'O mesmo nos grupos do Inbox.',
    },
  ],
} satisfies ChangelogEntry;
