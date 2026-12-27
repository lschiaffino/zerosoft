import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-1343-social-email-reports',
  date: '2026-12-23',
  title: {
    en: 'Social: analytics reports by email, every week or every month',
    es: 'Social: reportes de métricas por email, cada semana o cada mes',
    pt: 'Social: relatórios de métricas por email, toda semana ou todo mês',
  },
  items: [
    {
      product: 'social',
      en: 'Email reports in Social analytics schedules a summary for a day and time: posts, impressions, reach, engagement, clicks and followers against the previous period, the posts with the most engagement and the split by network. The weekly one covers the 7 days before it is sent and the monthly one the previous month.',
      es: 'Reportes por email, en la analítica de Social, programa un resumen para un día y una hora: publicaciones, impresiones, alcance, interacción, clics y seguidores contra el período anterior, las publicaciones con más interacción y el reparto por red. El semanal cubre los 7 días antes del envío y el mensual, el mes anterior.',
      pt: 'Relatórios por email, na análise do Social, agenda um resumo para um dia e uma hora: publicações, impressões, alcance, interação, cliques e seguidores em relação ao período anterior, as publicações com mais interação e a divisão por rede. O semanal cobre os 7 dias antes do envio e o mensal, o mês anterior.',
    },
    {
      product: 'social',
      en: 'Anyone with Social can schedule one for themselves, and a Social admin can add teammates. Each person gets only the accounts they can see. Preview email shows what it will look like today without sending it, and every email has a link to stop getting it.',
      es: 'Cualquiera con Social puede programarlo para sí, y un admin de Social puede sumar a otras personas. Cada persona recibe solo las cuentas que ve. Ver el email muestra cómo se vería hoy sin mandarlo, y cada email trae un link para dejar de recibirlo.',
      pt: 'Qualquer pessoa com o Social pode agendar para si, e um admin do Social pode adicionar outras pessoas. Cada pessoa recebe só as contas que vê. Ver o email mostra como ficaria hoje sem enviar, e cada email traz um link para deixar de recebê-lo.',
    },
  ],
} satisfies ChangelogEntry;
