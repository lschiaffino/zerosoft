import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-1719-cal-confirm-where-link',
  date: '2026-12-18',
  title: {
    en: 'Cal: the booking confirmation keeps the meeting link as you wrote it',
    es: 'Cal: la confirmación de la reserva muestra el link de la reunión tal como lo escribiste',
    pt: 'Cal: a confirmação da reserva mostra o link da reunião como você escreveu',
  },
  items: [
    {
      product: 'cal',
      en: 'On the confirmation page, Where showed a meeting link with a capital first letter ("Https://...") and as plain text. It is now a link that opens the meeting. The guest name also stays as typed; only the date starts with a capital letter.',
      es: 'En la página de confirmación, Dónde mostraba el link de la reunión con la primera letra en mayúscula ("Https://...") y como texto. Ahora es un link que abre la reunión. El nombre del invitado también queda como se escribió; solo la fecha arranca con mayúscula.',
      pt: 'Na página de confirmação, Onde mostrava o link da reunião com a primeira letra maiúscula ("Https://...") e como texto. Agora é um link que abre a reunião. O nome do convidado também fica como foi digitado; só a data começa com maiúscula.',
    },
  ],
} satisfies ChangelogEntry;
