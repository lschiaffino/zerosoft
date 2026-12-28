import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-1400-pulse-alert-webhooks',
  date: '2026-11-30',
  title: {
    en: 'Pulse: alerts can post to Slack, Discord or a webhook',
    es: 'Pulse: las alertas pueden avisar en Slack, Discord o un webhook',
    pt: 'Pulse: os alertas podem avisar no Slack, no Discord ou em um webhook',
  },
  items: [
    {
      product: 'pulse',
      en: 'An alert on a trends insight can now have a webhook URL. Paste a Slack incoming webhook or a Discord webhook and the message arrives formatted for that app, with a link to the insight; any other https URL gets JSON with the alert, the insight, the value and the previous value. It posts once each time the alert starts firing, next to the in-app notice and the optional email. Add the URL when you create the alert or later from the Webhook button on the alert, send a test from there, and see on the alert when the last delivery failed. The URL is stored encrypted and only its host shows in the app.',
      es: 'Una alerta sobre un insight de tendencias ahora puede tener una URL de webhook. Pegá un webhook entrante de Slack o un webhook de Discord y el mensaje llega con el formato de esa app, con un link al insight; cualquier otra URL https recibe un JSON con la alerta, el insight, el valor y el valor anterior. Avisa una vez cada vez que la alerta empieza a dispararse, junto al aviso en la app y el email opcional. Agregá la URL al crear la alerta o después desde el botón Webhook de la alerta, enviá una prueba desde ahí y mirá en la alerta si la última entrega falló. La URL se guarda cifrada y en la app solo se ve su host.',
      pt: 'Um alerta sobre um insight de tendências agora pode ter uma URL de webhook. Cole um webhook de entrada do Slack ou um webhook do Discord e a mensagem chega no formato desse app, com um link para o insight; qualquer outra URL https recebe um JSON com o alerta, o insight, o valor e o valor anterior. Avisa uma vez cada vez que o alerta começa a disparar, junto com o aviso no app e o email opcional. Adicione a URL ao criar o alerta ou depois pelo botão Webhook do alerta, envie um teste por ali e veja no alerta se a última entrega falhou. A URL fica salva criptografada e no app só aparece o host.',
    },
  ],
} satisfies ChangelogEntry;
