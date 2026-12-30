import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-0230-inbox-api-locked-chats',
  date: '2026-12-30',
  title: {
    en: 'Inbox API: locked chats stay locked',
    es: 'API de Inbox: los chats bloqueados siguen bloqueados',
    pt: 'API do Inbox: as conversas bloqueadas continuam bloqueadas',
  },
  items: [
    {
      product: 'inbox',
      en: 'A chat you locked with your PIN no longer opens through the API, even with its id: reading it, changing it or replying to it answers as if it did not exist. It already stayed out of the list.',
      es: 'Un chat que bloqueaste con tu PIN ya no se abre por la API, aunque se sepa su id: leerlo, cambiarlo o responderle contesta como si no existiera. De la lista ya quedaba afuera.',
      pt: 'Uma conversa que você bloqueou com seu PIN não abre mais pela API, mesmo com o id: ler, alterar ou responder responde como se ela não existisse. Da lista ela já ficava de fora.',
    },
  ],
} satisfies ChangelogEntry;
