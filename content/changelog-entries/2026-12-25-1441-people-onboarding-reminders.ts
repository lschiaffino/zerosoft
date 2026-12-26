import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1441-people-onboarding-reminders',
  date: '2026-12-25',
  title: {
    en: 'People: reminders for onboarding tasks',
    es: 'People: recordatorios de tareas de ingreso',
    pt: 'People: lembretes de tarefas de integração',
  },
  items: [
    {
      product: 'people',
      en: 'Whoever has an open onboarding or offboarding task gets a reminder in the app and by email the day before it is due, on the due date and the day after, at 9:00 in their time zone, like in BambooHR. HR can also send a reminder by hand from a checklist, once a day.',
      es: 'Quien tiene una tarea abierta de ingreso o salida recibe un recordatorio en la app y por email el día antes del vencimiento, el día que vence y el día después, a las 9:00 de su zona horaria, como en BambooHR. HR también puede mandar un recordatorio a mano desde una checklist, una vez por día.',
      pt: 'Quem tem uma tarefa aberta de integração ou desligamento recebe um lembrete no app e por email no dia anterior ao vencimento, no dia do vencimento e no dia seguinte, às 9:00 do seu fuso horário, como no BambooHR. O RH também pode enviar um lembrete manualmente por uma checklist, uma vez por dia.',
    },
  ],
} satisfies ChangelogEntry;
