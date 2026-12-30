import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-2058-wa-quote-bold',
  date: '2026-12-29',
  title: {
    en: 'Lines and Inbox: bold text in a quoted message looks like WhatsApp',
    es: 'Lines e Inbox: la negrita de un mensaje citado se ve como en WhatsApp',
    pt: 'Lines e Inbox: o negrito de uma mensagem citada aparece como no WhatsApp',
  },
  items: [
    {
      product: 'groups',
      en: 'When a reply quotes a message with bold text (*like this*), the bold words took the color of the quoted author and were barely heavier than the rest. Now they keep the color of the quoted text and are bold, like on WhatsApp Web. The author keeps their color.',
      es: 'Cuando una respuesta cita un mensaje con negrita (*así*), las palabras en negrita tomaban el color de quien escribió el mensaje citado y casi no se distinguían del resto. Ahora van en el color del texto citado y en negrita, como en WhatsApp Web. El nombre de quien escribió sigue en su color.',
      pt: 'Quando uma resposta cita uma mensagem com negrito (*assim*), as palavras em negrito pegavam a cor de quem escreveu a mensagem citada e quase não se distinguiam do resto. Agora ficam na cor do texto citado e em negrito, como no WhatsApp Web. O nome de quem escreveu continua na sua cor.',
    },
    {
      product: 'inbox',
      en: 'Same in WhatsApp chats in Inbox: bold text in a quote keeps the color of the quoted text, and the author keeps theirs.',
      es: 'Igual en los chats de WhatsApp de Inbox: la negrita de una cita va en el color del texto citado, y el nombre de quien escribió en el suyo.',
      pt: 'Igual nas conversas de WhatsApp do Inbox: o negrito de uma citação fica na cor do texto citado, e o nome de quem escreveu na sua.',
    },
  ],
} satisfies ChangelogEntry;
