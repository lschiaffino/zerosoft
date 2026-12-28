import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-1512-wa-unsent-time-overlap',
  date: '2026-12-04',
  title: {
    en: 'Lines and Inbox: the time of a message that did not go out no longer covers its text',
    es: 'Lines e Inbox: la hora de un mensaje que no salió ya no tapa su texto',
    pt: 'Lines e Inbox: a hora de uma mensagem que não saiu não cobre mais o texto',
  },
  items: [
    {
      product: 'groups',
      en: 'When a message could not be sent, the time, the warning and the retry button sat on top of the last word of a short message (on the phone you read “prueba11:17”). The text now leaves room for them, and also for the star of a starred message.',
      es: 'Cuando un mensaje no se pudo enviar, la hora, el aviso y el botón de reintentar quedaban encima de la última palabra de un mensaje corto (en el teléfono se leía “prueba11:17”). Ahora el texto les deja lugar, y también a la estrella de un mensaje destacado.',
      pt: 'Quando uma mensagem não podia ser enviada, a hora, o aviso e o botão de tentar de novo ficavam em cima da última palavra de uma mensagem curta (no celular se lia “prueba11:17”). Agora o texto deixa espaço para eles, e também para a estrela de uma mensagem favoritada.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox: a WhatsApp message that did not go out leaves room for its retry button.',
      es: 'Lo mismo en Inbox: un mensaje de WhatsApp que no salió deja lugar para su botón de reintentar.',
      pt: 'O mesmo no Inbox: uma mensagem de WhatsApp que não saiu deixa espaço para o botão de tentar de novo.',
    },
  ],
} satisfies ChangelogEntry;
