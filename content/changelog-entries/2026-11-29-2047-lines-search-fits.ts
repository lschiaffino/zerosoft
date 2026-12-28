import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-2047-lines-search-fits',
  date: '2026-11-29',
  title: {
    en: 'Lines: the chat search box reads in full',
    es: 'Lines: el buscador de chats se lee entero',
    pt: 'Lines: a busca de conversas aparece inteira',
  },
  items: [
    {
      product: 'groups',
      en: 'The search box above the chat list now says "Search (/)", like in Inbox. Before, its text was cut off next to the filter buttons ("Search chats an...").',
      es: 'El buscador arriba de la lista de chats ahora dice "Buscar (/)", como en Inbox. Antes el texto se cortaba al lado de los botones de filtro ("Buscar chats y...").',
      pt: 'A busca acima da lista de conversas agora diz "Buscar (/)", como no Inbox. Antes o texto era cortado ao lado dos botões de filtro ("Buscar convers...").',
    },
  ],
} satisfies ChangelogEntry;
