import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-0500-time-duration-formats',
  date: '2026-12-31',
  title: {
    en: 'Time: more ways to type a duration',
    es: 'Time: más formas de escribir una duración',
    pt: 'Time: mais jeitos de escrever uma duração',
  },
  items: [
    {
      product: 'time',
      en: 'The timesheet and the week grid now understand "1h30", ".5", "1 hr", "2 hours", "30 min" and the same words in Spanish and Portuguese ("2 horas", "15 minutos"). Before, they said the duration was invalid. "1:30", "1.5" and "90m" work as before.',
      es: 'La hoja de horas y la grilla semanal ahora entienden "1h30", ",5", "1 hr", "2 horas", "30 min" y "15 minutos", también en inglés y portugués. Antes decían que la duración no era válida. "1:30", "1,5" y "90m" andan como antes.',
      pt: 'A folha de horas e a grade semanal agora entendem "1h30", ",5", "1 hr", "2 horas", "30 min" e "15 minutos", também em inglês e espanhol. Antes diziam que a duração não era válida. "1:30", "1,5" e "90m" funcionam como antes.',
    },
  ],
} satisfies ChangelogEntry;
