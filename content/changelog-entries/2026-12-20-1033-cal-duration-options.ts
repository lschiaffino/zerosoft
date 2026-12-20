import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-1033-cal-duration-options',
  date: '2026-12-20',
  title: {
    en: 'Cal: guests choose how long the meeting is',
    es: 'Cal: el invitado elige cuánto dura la reunión',
    pt: 'Cal: o convidado escolhe quanto dura a reunião',
  },
  items: [
    {
      product: 'cal',
      en: 'An event type can offer more than one duration, like 15, 30 or 60 minutes, on the same link. Tick them under the duration in the editor. The booking page shows them above the calendar, and the times and the booking follow the length the guest picked. Rescheduling keeps that length. A link with ?duration=60 opens with that option selected.',
      es: 'Un tipo de evento puede ofrecer más de una duración, como 15, 30 o 60 minutos, en el mismo link. Tildalas debajo de la duración en el editor. La página de reservas las muestra arriba del calendario, y los horarios y la reserva siguen el largo que eligió el invitado. Al reprogramar se mantiene ese largo. Un link con ?duration=60 abre con esa opción elegida.',
      pt: 'Um tipo de evento pode oferecer mais de uma duração, como 15, 30 ou 60 minutos, no mesmo link. Marque-as abaixo da duração no editor. A página de reservas mostra as opções acima do calendário, e os horários e a reserva seguem a duração que o convidado escolheu. Ao remarcar, essa duração se mantém. Um link com ?duration=60 abre com essa opção escolhida.',
    },
  ],
} satisfies ChangelogEntry;
