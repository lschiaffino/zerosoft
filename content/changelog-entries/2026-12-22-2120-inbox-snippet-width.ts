import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-2120-inbox-snippet-width',
  date: '2026-12-22',
  title: {
    en: 'Inbox: the ";" snippet list is as wide as the "/" menu',
    es: 'Inbox: la lista de snippets de ";" tiene el ancho del menú "/"',
    pt: 'Inbox: a lista de snippets do ";" tem a largura do menu "/"',
  },
  items: [
    {
      product: 'inbox',
      en: 'On a computer, the snippet list that ";" opens no longer stretches across the whole chat: it has the width of the "/" menu, so each shortcut sits next to its title. On the phone it still goes edge to edge.',
      es: 'En la computadora, la lista de snippets que abre ";" ya no se estira a todo el ancho del chat: tiene el ancho del menú "/", así cada atajo queda cerca de su título. En el teléfono sigue de borde a borde.',
      pt: 'No computador, a lista de snippets que o ";" abre não se estica mais por toda a conversa: tem a largura do menu "/", então cada atalho fica perto do seu título. No celular continua de ponta a ponta.',
    },
  ],
} satisfies ChangelogEntry;
