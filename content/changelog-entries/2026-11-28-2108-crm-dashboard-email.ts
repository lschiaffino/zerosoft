import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-28-2108-crm-dashboard-email',
  date: '2026-11-28',
  title: {
    en: 'CRM: email a dashboard every day, week or month',
    es: 'CRM: mandar un dashboard por email cada día, semana o mes',
    pt: 'CRM: enviar um dashboard por email todo dia, semana ou mês',
  },
  items: [
    {
      product: 'crm',
      en: 'Actions › Email this dashboard schedules it daily, weekly or monthly at the time you pick, for people who can see the dashboard. Each recipient gets a summary of every report counted with their own access, a link to open it and a link to stop getting it. If you can only view the dashboard, you can schedule it for yourself.',
      es: 'Acciones › Enviar por email lo programa cada día, semana o mes a la hora que elijas, para personas que ven el dashboard. Cada destinatario recibe un resumen de cada reporte contado con su propio acceso, el link para abrirlo y otro para no recibirlo más. Si solo podés ver el dashboard, lo podés programar para vos.',
      pt: 'Ações › Enviar por email o agenda todo dia, semana ou mês no horário que você escolher, para pessoas que veem o dashboard. Cada destinatário recebe um resumo de cada relatório contado com o próprio acesso, o link para abri-lo e outro para não recebê-lo mais. Se você só pode ver o dashboard, pode agendá-lo para você.',
    },
  ],
} satisfies ChangelogEntry;
