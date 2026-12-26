import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-1442-pulse-alert-teams',
  date: '2026-12-24',
  title: {
    en: 'Pulse: alerts on Microsoft Teams',
    es: 'Pulse: alertas en Microsoft Teams',
    pt: 'Pulse: alertas no Microsoft Teams',
  },
  items: [
    {
      product: 'pulse',
      en: 'A Pulse alert can post to a Microsoft Teams channel. Paste the URL of a Teams workflow made with "Post to a channel when a webhook request is received", or of an older Incoming Webhook. The alert posts a card with the message and a button that opens the insight. Send test checks it right away.',
      es: 'Una alerta de Pulse puede publicar en un canal de Microsoft Teams. Pegá la URL de un flujo de Teams creado con "Post to a channel when a webhook request is received", o la de un Incoming Webhook viejo. La alerta publica una tarjeta con el mensaje y un botón que abre el insight. Enviar prueba lo comprueba en el momento.',
      pt: 'Um alerta do Pulse pode publicar em um canal do Microsoft Teams. Cole a URL de um fluxo do Teams criado com "Post to a channel when a webhook request is received", ou a de um Incoming Webhook antigo. O alerta publica um cartão com a mensagem e um botão que abre o insight. Enviar teste confere na hora.',
    },
  ],
} satisfies ChangelogEntry;
