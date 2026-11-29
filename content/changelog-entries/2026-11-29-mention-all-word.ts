import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-mention-all-word',
  date: '2026-11-29',
  title: {
    en: 'Lines and Inbox: @all only as a whole word',
    es: 'Lines e Inbox: @todos solo como palabra entera',
    pt: 'Lines e Inbox: @todos só como palavra inteira',
  },
  items: [
    {
      product: 'groups',
      en: 'Words that start with @all, like @all-hands, no longer mention everyone in the group, in the message field or in sends to many chats.',
      es: 'Las palabras que empiezan con @all o @todos, como @all-hands, ya no mencionan a todo el grupo, ni en el campo ni en los envíos a varios chats.',
      pt: 'Palavras que começam com @all ou @todos, como @all-hands, não mencionam mais o grupo inteiro, nem no campo nem nos envios para várias conversas.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox groups.',
      es: 'Lo mismo en los grupos de Inbox.',
      pt: 'O mesmo nos grupos do Inbox.',
    },
  ],
} satisfies ChangelogEntry;
