import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-1733-inbox-drafts-view',
  date: '2026-12-16',
  title: {
    en: 'Inbox: a Drafts view',
    es: 'Inbox: una vista Borradores',
    pt: 'Inbox: uma visão Rascunhos',
  },
  items: [
    {
      product: 'inbox',
      en: 'Like Drafts in Superhuman and Gmail: a new Drafts view in the Inbox sidebar lists every chat and email where you wrote something and did not send it, including archived and snoozed ones and the reply drafts the AI leaves. Open one and the draft is in the composer; send it or clear it and it leaves the list.',
      es: 'Como Borradores en Superhuman y Gmail: una vista Borradores nueva en la barra lateral de Inbox lista cada chat y correo donde escribiste algo y no lo mandaste, también los archivados y pospuestos y los borradores de respuesta que deja la IA. Abrís uno y el borrador está en el campo de escribir; lo mandás o lo borrás y sale de la lista.',
      pt: 'Como Rascunhos no Superhuman e no Gmail: uma nova visão Rascunhos na barra lateral do Inbox lista cada conversa e e-mail em que você escreveu algo e não enviou, também os arquivados e adiados e os rascunhos de resposta que a IA deixa. Abra um e o rascunho está no campo de escrever; envie ou apague e ele sai da lista.',
    },
  ],
} satisfies ChangelogEntry;
