import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-1900-inbox-reply-clears-field',
  date: '2026-12-31',
  title: {
    en: 'Replying in Inbox frees the message box right away',
    es: 'Responder en Inbox deja el campo libre al instante',
    pt: 'Responder no Inbox libera o campo na hora',
  },
  items: [
    {
      product: 'inbox',
      en: 'When you reply to a message with a quote and press Enter, the box empties at once and the message appears with its clock and the quote, like a normal message. Before, the text stayed in the box until WhatsApp answered, Enter did nothing, and what you kept typing was added to the previous message.',
      es: 'Cuando respondés un mensaje citándolo y apretás Enter, el campo se vacía al instante y el mensaje aparece con el reloj y la cita, como uno común. Antes el texto quedaba en el campo hasta que WhatsApp contestaba, Enter no hacía nada y lo que seguías escribiendo se sumaba al mensaje anterior.',
      pt: 'Quando você responde uma mensagem citando e aperta Enter, o campo esvazia na hora e a mensagem aparece com o relógio e a citação, como uma comum. Antes o texto ficava no campo até o WhatsApp responder, o Enter não fazia nada e o que você continuava escrevendo se somava à mensagem anterior.',
    },
    {
      product: 'inbox',
      en: 'Sending a message no longer erases the draft of the next one you were already typing while it went out.',
      es: 'Mandar un mensaje ya no borra el borrador del próximo que ya estabas escribiendo mientras salía.',
      pt: 'Enviar uma mensagem não apaga mais o rascunho da próxima que você já estava escrevendo enquanto ela saía.',
    },
  ],
} satisfies ChangelogEntry;
