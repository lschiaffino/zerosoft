import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-1502-contacts-search-words',
  date: '2026-12-14',
  title: {
    en: 'Lines and Inbox: Contacts finds a person by their words in any order',
    es: 'Lines e Inbox: Contactos encuentra a una persona por sus palabras en cualquier orden',
    pt: 'Lines e Inbox: Contatos encontra uma pessoa pelas palavras em qualquer ordem',
  },
  items: [
    {
      product: 'groups',
      en: 'In Contacts, "perez jose" now finds José Pérez: every word you type has to be in the name, in any order and without accents, the same as the chat search.',
      es: 'En Contactos, "perez jose" ahora encuentra a José Pérez: cada palabra que escribís tiene que estar en el nombre, en cualquier orden y sin acentos, igual que la búsqueda de chats.',
      pt: 'Em Contatos, "perez jose" agora encontra José Pérez: cada palavra digitada precisa estar no nome, em qualquer ordem e sem acentos, igual à busca de conversas.',
    },
    {
      product: 'inbox',
      en: 'The same in the Contacts list of Inbox.',
      es: 'Lo mismo en la lista de Contactos de Inbox.',
      pt: 'O mesmo na lista de Contatos do Inbox.',
    },
  ],
} satisfies ChangelogEntry;
