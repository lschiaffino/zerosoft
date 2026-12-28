import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-0031-lines-inbox-event-answers-history',
  date: '2026-12-13',
  title: {
    en: 'Lines and Inbox: event answers from the history are no longer lost',
    es: 'Lines e Inbox: las respuestas a eventos del historial ya no se pierden',
    pt: 'Lines e Inbox: as respostas a eventos do histórico não se perdem mais',
  },
  items: [
    {
      product: 'groups',
      en: 'When you link or relink a line, WhatsApp sends the history in several parts, and the answer to an event (going, maybe, not going) could arrive before the event itself and get dropped. Now it waits for its event and shows on the card once the event arrives. If someone changed their answer, the newest one wins, and an old answer that comes back with the history no longer replaces a newer one.',
      es: 'Al vincular o re-vincular una línea, WhatsApp manda el historial en varias partes, y la respuesta a un evento (voy, quizás, no voy) podía llegar antes que el evento y perderse. Ahora espera a su evento y aparece en la tarjeta cuando el evento llega. Si alguien cambió su respuesta, gana la más nueva, y una respuesta vieja que vuelve con el historial ya no reemplaza a una más nueva.',
      pt: 'Ao vincular ou revincular uma linha, o WhatsApp envia o histórico em várias partes, e a resposta a um evento (vou, talvez, não vou) podia chegar antes do evento e se perder. Agora ela espera pelo seu evento e aparece no cartão quando o evento chega. Se alguém mudou a resposta, vale a mais nova, e uma resposta antiga que volta com o histórico não substitui mais uma mais nova.',
    },
    {
      product: 'inbox',
      en: 'The same in the WhatsApp chats of Inbox.',
      es: 'Lo mismo en los chats de WhatsApp de Inbox.',
      pt: 'O mesmo nas conversas do WhatsApp do Inbox.',
    },
  ],
} satisfies ChangelogEntry;
