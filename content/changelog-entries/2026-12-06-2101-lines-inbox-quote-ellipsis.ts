import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-2101-lines-inbox-quote-ellipsis',
  date: '2026-12-06',
  title: {
    en: 'Lines and Inbox: the quote of a long message ends in …',
    es: 'Lines e Inbox: la cita de un mensaje largo termina en …',
    pt: 'Lines e Inbox: a citação de uma mensagem longa termina em …',
  },
  items: [
    {
      product: 'groups',
      en: 'When you reply to a long message, the quote above your reply shows up to 3 lines and ends in … like WhatsApp Web. In a wide chat the quote used to stop mid sentence without the …, so it read like the whole message.',
      es: 'Al responder un mensaje largo, la cita arriba de tu respuesta muestra hasta 3 líneas y termina en … como en WhatsApp Web. En un chat ancho la cita se cortaba a mitad de frase sin los …, y parecía el mensaje entero.',
      pt: 'Ao responder uma mensagem longa, a citação acima da sua resposta mostra até 3 linhas e termina em … como no WhatsApp Web. Numa conversa larga a citação parava no meio da frase sem as …, e parecia a mensagem inteira.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox, also for a reply in private to a group message.',
      es: 'Lo mismo en Inbox, también en una respuesta en privado a un mensaje de un grupo.',
      pt: 'O mesmo no Inbox, também numa resposta em particular a uma mensagem de um grupo.',
    },
  ],
} satisfies ChangelogEntry;
