import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-1550-inbox-snippet-picker',
  date: '2026-12-22',
  title: {
    en: 'Inbox: the ";" snippet list closes when you click outside and no longer leaves "Draft: ;"',
    es: 'Inbox: la lista de snippets de ";" se cierra con un clic afuera y ya no deja "Borrador: ;"',
    pt: 'Inbox: a lista de snippets do ";" fecha com um clique fora e não deixa mais "Rascunho: ;"',
  },
  items: [
    {
      product: 'inbox',
      en: 'The snippet list that ";" opens in a chat or an email now closes when you click or tap outside it, like the other menus. Esc still closes it and keeps what you typed.',
      es: 'La lista de snippets que abre ";" en un chat o en un correo ahora se cierra con un clic o un toque afuera, como los otros menús. Esc la sigue cerrando y deja lo que escribiste.',
      pt: 'A lista de snippets que o ";" abre em uma conversa ou em um e-mail agora fecha com um clique ou toque fora dela, como os outros menus. Esc continua fechando e mantém o que você digitou.',
    },
    {
      product: 'inbox',
      en: 'Each snippet shortcut sits at the right edge of its row instead of floating in the middle on wide screens.',
      es: 'El atajo de cada snippet va al borde derecho de su fila en vez de quedar flotando en el medio en pantallas anchas.',
      pt: 'O atalho de cada snippet fica na borda direita da linha em vez de flutuar no meio em telas largas.',
    },
    {
      product: 'inbox',
      en: 'A lone ";" or a half-typed shortcut is the snippet list, not a message: the chat row no longer shows it as a draft and it is not saved.',
      es: 'Un ";" solo o un atajo a medio escribir es la lista de snippets, no un mensaje: la fila del chat ya no lo muestra como borrador y no se guarda.',
      pt: 'Um ";" sozinho ou um atalho digitado pela metade é a lista de snippets, não uma mensagem: a linha da conversa não mostra mais isso como rascunho e não é salvo.',
    },
  ],
} satisfies ChangelogEntry;
