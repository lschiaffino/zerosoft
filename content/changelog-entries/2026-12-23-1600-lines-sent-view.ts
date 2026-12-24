import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-1600-lines-sent-view',
  date: '2026-12-23',
  title: {
    en: 'Lines: a Sent view',
    es: 'Lines: una vista Enviados',
    pt: 'Lines: uma visão Enviados',
  },
  items: [
    {
      product: 'groups',
      en: 'Sent, in the sidebar and in ⌘K, lists the chats where you wrote, newest message first, with what you sent. 1:1 chats say Awaiting reply until the contact answers. Each person sees their own.',
      es: 'Enviados, en la barra lateral y en ⌘K, lista los chats donde escribiste, del último mensaje al más viejo, con lo que mandaste. Los chats 1:1 dicen Espera respuesta hasta que el contacto contesta. Cada persona ve los suyos.',
      pt: 'Enviados, na barra lateral e no ⌘K, lista as conversas em que você escreveu, da mensagem mais recente para a mais antiga, com o que você enviou. As conversas 1:1 dizem Aguarda resposta até o contato responder. Cada pessoa vê as suas.',
    },
  ],
} satisfies ChangelogEntry;
