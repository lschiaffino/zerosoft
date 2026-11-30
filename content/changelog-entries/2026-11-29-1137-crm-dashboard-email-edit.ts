import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1137-crm-dashboard-email-edit',
  date: '2026-11-29',
  title: {
    en: 'CRM: edit a scheduled dashboard email',
    es: 'CRM: editar el envío programado de un dashboard',
    pt: 'CRM: editar o envio agendado de um dashboard',
  },
  items: [
    {
      product: 'crm',
      en: 'In Actions › Email this dashboard, Edit on a scheduled email changes its frequency, day, time, recipients and note without stopping it and scheduling it again. The next send moves to the new time.',
      es: 'En Acciones › Enviar por email, Editar en un envío programado cambia la frecuencia, el día, la hora, los destinatarios y la nota sin frenarlo y volver a programarlo. El próximo envío pasa a la hora nueva.',
      pt: 'Em Ações › Enviar por email, Editar em um envio agendado muda a frequência, o dia, o horário, os destinatários e a nota sem pará-lo e agendá-lo de novo. O próximo envio passa para o novo horário.',
    },
  ],
} satisfies ChangelogEntry;
