import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-1403-pulse-alert-history',
  date: '2026-12-13',
  title: {
    en: 'Pulse: history of each alert',
    es: 'Pulse: historial de cada alerta',
    pt: 'Pulse: histórico de cada alerta',
  },
  items: [
    {
      product: 'pulse',
      en: 'Each alert on an insight now has a History button. It lists the last 50 checks with the result (fired, still firing, OK, no data or error), the value against the previous period, and who was notified: people in the app, emails sent and whether the Slack, Discord or webhook message went out or failed, with the error.',
      es: 'Cada alerta de un insight ahora tiene un botón Historial. Muestra los últimos 50 chequeos con el resultado (disparó, sigue disparada, OK, sin datos o error), el valor contra el período anterior y a quién se avisó: personas en la app, emails enviados y si el mensaje a Slack, Discord o el webhook salió o falló, con el error.',
      pt: 'Cada alerta de um insight agora tem um botão Histórico. Ele mostra as últimas 50 verificações com o resultado (disparou, continua disparado, OK, sem dados ou erro), o valor contra o período anterior e quem foi avisado: pessoas no app, emails enviados e se a mensagem para Slack, Discord ou o webhook saiu ou falhou, com o erro.',
    },
  ],
} satisfies ChangelogEntry;
