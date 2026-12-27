import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-2200-lines-drafts-view',
  date: '2026-12-16',
  title: {
    en: 'Lines: a Drafts view',
    es: 'Lines: una vista Borradores',
    pt: 'Lines: uma visão Rascunhos',
  },
  items: [
    {
      product: 'groups',
      en: 'Drafts in the Lines sidebar lists every chat where you wrote something and did not send it in this tab, with the text. Open takes you to the chat with the text in the field, Discard removes it with Undo, and sending it or clearing the field takes it off the list. The same view Inbox has.',
      es: 'Borradores en la barra lateral de Lines lista cada chat donde escribiste algo y no lo mandaste en esta pestaña, con el texto. Abrir te lleva al chat con el texto en el campo, Descartar lo borra con Deshacer, y mandarlo o vaciar el campo lo saca de la lista. La misma vista que tiene Inbox.',
      pt: 'Rascunhos na barra lateral do Lines lista cada conversa em que você escreveu algo e não enviou nesta aba, com o texto. Abrir leva para a conversa com o texto no campo, Descartar apaga com Desfazer, e enviar ou apagar o campo tira da lista. A mesma visão que o Inbox tem.',
    },
  ],
} satisfies ChangelogEntry;
