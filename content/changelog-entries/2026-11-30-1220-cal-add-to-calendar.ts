import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-1220-cal-add-to-calendar',
  date: '2026-11-30',
  title: {
    en: 'Cal: add the booking to your calendar from the confirmation page',
    es: 'Cal: agregá la reserva a tu calendario desde la página de confirmación',
    pt: 'Cal: adicione a reserva ao seu calendário na página de confirmação',
  },
  items: [
    {
      product: 'cal',
      en: 'After booking, the confirmation page has links to add the meeting to Google Calendar or Outlook, or to download an .ics file for Apple Calendar and others. You no longer have to open the email first.',
      es: 'Después de reservar, la página de confirmación tiene links para agregar la reunión a Google Calendar u Outlook, o para bajar un archivo .ics para Apple Calendar y otros. Ya no hace falta abrir el mail primero.',
      pt: 'Depois de reservar, a página de confirmação tem links para adicionar a reunião ao Google Calendar ou Outlook, ou para baixar um arquivo .ics para o Apple Calendar e outros. Você não precisa mais abrir o e-mail primeiro.',
    },
  ],
} satisfies ChangelogEntry;
