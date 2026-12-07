import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-flow-schedule-days',
  date: '2026-12-07',
  title: {
    en: 'Flow: daily schedules can run on weekdays or weekends only',
    es: 'Flow: los horarios diarios pueden correr solo de lunes a viernes o solo fines de semana',
    pt: 'Flow: os horários diários podem rodar só de segunda a sexta ou só aos fins de semana',
  },
  items: [
    {
      product: 'flow',
      en: 'The Schedule trigger in daily mode has a new Days option: every day, Monday to Friday, or Saturday and Sunday. The weekday is read in the flow\'s time zone, so a 9:00 stand-up digest in Los Angeles skips Saturday and Sunday there, not in UTC. Existing flows keep running every day.',
      es: 'El trigger Horario en modo diario tiene una opción nueva, Días: todos los días, de lunes a viernes, o sábado y domingo. El día de la semana se lee en la zona horaria del flow, así que un resumen de las 9:00 en Los Ángeles salta el sábado y el domingo de ahí, no los de UTC. Los flows existentes siguen corriendo todos los días.',
      pt: 'O gatilho Horário no modo diário tem uma nova opção, Dias: todos os dias, de segunda a sexta, ou sábado e domingo. O dia da semana é lido no fuso horário do flow, então um resumo das 9:00 em Los Angeles pula sábado e domingo de lá, não os de UTC. Os flows existentes continuam rodando todos os dias.',
    },
  ],
} satisfies ChangelogEntry;
