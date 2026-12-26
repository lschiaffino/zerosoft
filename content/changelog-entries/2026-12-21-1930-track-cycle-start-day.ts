import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-1930-track-cycle-start-day',
  date: '2026-12-21',
  title: {
    en: 'Track: start day for automatic cycles',
    es: 'Track: día de inicio de los cycles automáticos',
    pt: 'Track: dia de início dos cycles automáticos',
  },
  items: [
    {
      product: 'track',
      en: 'As in Linear, automatic cycles in team settings › Cycles can start on a fixed day of the week. The first cycle can be shorter so the next one lands on that day, and changing the day reschedules the upcoming cycles. "Any day" keeps the previous behavior.',
      es: 'Como en Linear, los cycles automáticos en los ajustes del team › Cycles pueden empezar un día fijo de la semana. El primer cycle puede ser más corto para que el siguiente caiga ese día, y cambiar el día reprograma los cycles próximos. "Cualquier día" mantiene lo de antes.',
      pt: 'Como no Linear, os cycles automáticos nas configurações do time › Cycles podem começar em um dia fixo da semana. O primeiro cycle pode ser mais curto para que o seguinte caia nesse dia, e mudar o dia reagenda os cycles próximos. "Qualquer dia" mantém o comportamento anterior.',
    },
  ],
} satisfies ChangelogEntry;
