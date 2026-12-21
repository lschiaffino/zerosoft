import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-1116-chat-search-date-go',
  date: '2026-12-21',
  title: {
    en: 'Lines and Inbox: Go to a date lines up with its field',
    es: 'Lines e Inbox: Ir a una fecha queda alineado con su campo',
    pt: 'Lines e Inbox: Ir para uma data fica alinhado com o campo',
  },
  items: [
    {
      product: 'groups',
      en: 'In Search messages, the Go button next to the date is now as tall as the date field, in every look and on the phone. It used to sit lower and smaller than the field.',
      es: 'En Buscar mensajes, el botón Ir al lado de la fecha ahora tiene el mismo alto que el campo de la fecha, en cada aspecto y en el teléfono. Antes quedaba más chico y más abajo que el campo.',
      pt: 'Em Pesquisar mensagens, o botão Ir ao lado da data agora tem a mesma altura do campo da data, em cada aparência e no celular. Antes ficava menor e mais baixo que o campo.',
    },
    {
      product: 'inbox',
      en: 'The same in the search of a WhatsApp chat in Inbox.',
      es: 'Lo mismo en la búsqueda de un chat de WhatsApp en Inbox.',
      pt: 'O mesmo na busca de uma conversa do WhatsApp no Inbox.',
    },
  ],
} satisfies ChangelogEntry;
