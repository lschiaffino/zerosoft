import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-2020-lines-details-avatar-initials',
  date: '2026-12-04',
  title: {
    en: 'Lines: readable initials on the large photo in chat details',
    es: 'Lines: iniciales legibles en la foto grande de los detalles del chat',
    pt: 'Lines: iniciais legíveis na foto grande dos detalhes da conversa',
  },
  items: [
    {
      product: 'groups',
      en: 'When a contact has no photo, the large circle at the top of the details panel showed its initials in the same gray as the phone number, hard to read on the colored circle. They are now white, like in the chat list and in Inbox, in every look.',
      es: 'Cuando un contacto no tiene foto, el círculo grande arriba del panel de detalles mostraba sus iniciales en el mismo gris que el número de teléfono, difícil de leer sobre el color. Ahora van en blanco, como en la lista de chats y en Inbox, en todos los aspectos.',
      pt: 'Quando um contato não tem foto, o círculo grande no topo do painel de detalhes mostrava as iniciais no mesmo cinza do número de telefone, difícil de ler sobre a cor. Agora ficam em branco, como na lista de conversas e no Inbox, em todas as aparências.',
    },
  ],
} satisfies ChangelogEntry;
