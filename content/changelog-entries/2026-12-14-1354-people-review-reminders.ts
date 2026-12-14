import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-1354-people-review-reminders',
  date: '2026-12-14',
  title: {
    en: 'People: reminders for pending reviews',
    es: 'People: recordatorios de evaluaciones pendientes',
    pt: 'People: lembretes de avaliações pendentes',
  },
  items: [
    {
      product: 'people',
      en: 'Whoever has a review left to write in an open cycle gets a reminder in the app and by email 7, 3 and 1 days before the due date and on the day itself, at 9 in the morning their time, like assessment reminders in BambooHR. HR can also send one by hand with Send reminder, once a day per cycle, and can now change the due date of a cycle after launching it.',
      es: 'Quien tiene una evaluación sin escribir en un ciclo abierto recibe un recordatorio en la app y por email 7, 3 y 1 días antes del vencimiento y el mismo día, a las 9 de la mañana de su hora, como los recordatorios de evaluaciones de BambooHR. HR también puede mandar uno a mano con Mandar recordatorio, una vez por día y por ciclo, y ahora puede cambiar el vencimiento de un ciclo después de lanzarlo.',
      pt: 'Quem tem uma avaliação por escrever em um ciclo aberto recebe um lembrete no app e por email 7, 3 e 1 dias antes do prazo e no próprio dia, às 9 da manhã no seu horário, como os lembretes de avaliação do BambooHR. O RH também pode enviar um manualmente com Enviar lembrete, uma vez por dia e por ciclo, e agora pode mudar o prazo de um ciclo depois de lançá-lo.',
    },
  ],
} satisfies ChangelogEntry;
