import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-1810-lines-last-seen',
  date: '2026-12-19',
  title: {
    en: 'Lines: "last seen" in one to one chats',
    es: 'Lines: "últ. vez" en los chats uno a uno',
    pt: 'Lines: "visto por último" nas conversas individuais',
  },
  items: [
    {
      product: 'groups',
      en: 'When a contact goes offline on WhatsApp, the header of a one to one chat shows "last seen today at 14:05" (or yesterday, or the date) under the name, like WhatsApp Web and Inbox. Typing and online still take its place while they last. Until WhatsApp sends it, the number shows there as before.',
      es: 'Cuando un contacto sale de WhatsApp, la cabecera de un chat uno a uno muestra "últ. vez hoy a las 14:05" (o ayer, o la fecha) debajo del nombre, como WhatsApp Web e Inbox. "Escribiendo" y "en línea" siguen ocupando ese lugar mientras duran. Hasta que WhatsApp la manda, ahí se sigue viendo el número.',
      pt: 'Quando um contato sai do WhatsApp, o cabeçalho de uma conversa individual mostra "visto por último hoje às 14:05" (ou ontem, ou a data) embaixo do nome, como no WhatsApp Web e no Inbox. "Digitando" e "online" continuam nesse lugar enquanto duram. Até o WhatsApp enviá-lo, ali continua aparecendo o número.',
    },
    {
      product: 'inbox',
      en: 'Inbox and Lines now write "last seen" the same way, with the year for dates from another year.',
      es: 'Inbox y Lines ahora escriben "últ. vez" igual, con el año en las fechas de otro año.',
      pt: 'Inbox e Lines agora escrevem "visto por último" do mesmo jeito, com o ano nas datas de outro ano.',
    },
  ],
} satisfies ChangelogEntry;
