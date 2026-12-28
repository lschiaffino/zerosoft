import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-0430-cal-limits-dst-midnight',
  date: '2026-12-28',
  title: {
    en: 'Cal: booking limits count the right day when the clock change skips midnight',
    es: 'Cal: los topes de reservas cuentan bien el día en que el cambio de hora se saltea la medianoche',
    pt: 'Cal: os limites de reservas contam o dia certo quando a mudança de horário pula a meia-noite',
  },
  items: [
    {
      product: 'cal',
      en: 'In time zones where daylight saving starts at midnight (Beirut, Cairo), the clock goes from 00:00 to 01:00 and that day used to start an hour early for the per-day, per-week and per-month limits. A meeting at 23:30 the night before counted toward the next day and could hide its slots. Now the day starts at 01:00, as on the clock.',
      es: 'En las zonas donde el horario de verano empieza a la medianoche (Beirut, El Cairo), el reloj pasa de 00:00 a 01:00 y ese día empezaba una hora antes para los topes por día, semana y mes. Una reunión a las 23:30 de la noche anterior se contaba en el día siguiente y podía ocultar sus horarios. Ahora el día empieza a la 01:00, como marca el reloj.',
      pt: 'Nos fusos em que o horário de verão começa à meia-noite (Beirute, Cairo), o relógio passa de 00:00 para 01:00 e esse dia começava uma hora antes para os limites por dia, semana e mês. Uma reunião às 23:30 da noite anterior contava no dia seguinte e podia esconder seus horários. Agora o dia começa à 01:00, como no relógio.',
    },
  ],
} satisfies ChangelogEntry;
