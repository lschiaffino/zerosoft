import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-1355-pulse-funnel-alerts',
  date: '2026-12-24',
  title: {
    en: 'Pulse: alerts on funnel conversion',
    es: 'Pulse: alertas sobre la conversión de un embudo',
    pt: 'Pulse: alertas sobre a conversão de um funil',
  },
  items: [
    {
      product: 'pulse',
      en: 'A saved funnel insight now has an Alerts panel. It watches the conversion rate from the first step to the last over the funnel\'s date range, every hour or day, and notifies you when it goes above or below a percentage or changes more than a given % from the period before. Notices in the app, by email and on Slack, Discord or a webhook show the rate with its %, and the alert history keeps each check.',
      es: 'Un insight de embudo guardado ahora tiene el panel de alertas. Mira la conversión del primer paso al último sobre el rango de fechas del embudo, cada hora o cada día, y te avisa cuando sube o baja de un porcentaje o cambia más de cierto % respecto del período anterior. Los avisos en la app, por email y en Slack, Discord o un webhook muestran la conversión con su %, y el historial de la alerta guarda cada chequeo.',
      pt: 'Um insight de funil salvo agora tem o painel de alertas. Ele acompanha a conversão da primeira etapa até a última no período de datas do funil, a cada hora ou dia, e avisa quando sobe ou cai de uma porcentagem ou muda mais de certo % em relação ao período anterior. Os avisos no app, por email e no Slack, Discord ou em um webhook mostram a conversão com o %, e o histórico do alerta guarda cada verificação.',
    },
  ],
} satisfies ChangelogEntry;
