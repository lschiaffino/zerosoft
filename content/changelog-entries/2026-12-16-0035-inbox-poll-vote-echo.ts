import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-0035-inbox-poll-vote-echo',
  date: '2026-12-16',
  title: {
    en: 'Inbox: votes and read receipts show up in the open chat right away',
    es: 'Inbox: los votos y las confirmaciones de lectura se ven al instante en el chat abierto',
    pt: 'Inbox: votos e confirmações de leitura aparecem na hora no chat aberto',
  },
  items: [
    {
      product: 'inbox',
      en: 'In the open chat, a poll vote that arrives, the confirmation of your own vote and the opening of an email with a read receipt now show without reopening the chat. Before, your vote could stay on "Waiting for WhatsApp" after WhatsApp had already confirmed it.',
      es: 'En el chat abierto, un voto de encuesta que llega, la confirmación de tu propio voto y la apertura de un correo con confirmación de lectura ahora se ven sin volver a abrir el chat. Antes tu voto podía quedar en "Esperando a WhatsApp" aunque WhatsApp ya lo había confirmado.',
      pt: 'No chat aberto, um voto de enquete que chega, a confirmação do seu próprio voto e a abertura de um e-mail com confirmação de leitura agora aparecem sem reabrir o chat. Antes seu voto podia ficar em "Aguardando o WhatsApp" mesmo depois de o WhatsApp confirmar.',
    },
  ],
} satisfies ChangelogEntry;
