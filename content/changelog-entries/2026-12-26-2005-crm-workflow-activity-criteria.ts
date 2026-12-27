import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-crm-workflow-activity-criteria',
  date: '2026-12-26',
  title: {
    en: 'CRM workflows: enroll by recent activity',
    es: 'CRM workflows: inscribir por actividad reciente',
    pt: 'CRM workflows: inscrever por atividade recente',
  },
  items: [
    {
      product: 'crm',
      en: 'A workflow filter or criterion can now look at activity: the contact, company or deal had (or had no) call, meeting, email, note, completed task or any activity in the last 1 to 365 days. Logging an activity or completing a task checks the criteria right away, and every hour a pass picks up records that went quiet, such as a contact with no calls in 30 days.',
      es: 'Un filtro o criterio de un workflow ahora puede mirar la actividad: el contacto, la empresa o el deal tuvo (o no tuvo) una llamada, reunión, email, nota, tarea completada o cualquier actividad en los últimos 1 a 365 días. Registrar una actividad o completar una tarea revisa los criterios en el momento, y cada hora una pasada toma los registros que se quedaron quietos, como un contacto sin llamadas en 30 días.',
      pt: 'Um filtro ou critério de um workflow agora pode olhar a atividade: o contato, a empresa ou o negócio teve (ou não teve) uma ligação, reunião, e-mail, nota, tarefa concluída ou qualquer atividade nos últimos 1 a 365 dias. Registrar uma atividade ou concluir uma tarefa verifica os critérios na hora, e a cada hora uma passada pega os registros que ficaram parados, como um contato sem ligações em 30 dias.',
    },
  ],
} satisfies ChangelogEntry;
