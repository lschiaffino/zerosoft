import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-1158-track-slack-reconfirm',
  date: '2026-11-30',
  title: {
    en: 'Track: Slack accounts linked before confirmation existed confirm once',
    es: 'Track: las cuentas de Slack vinculadas antes de la confirmación se confirman una vez',
    pt: 'Track: as contas do Slack vinculadas antes da confirmação são confirmadas uma vez',
  },
  items: [
    {
      product: 'track',
      en: 'If you linked your Slack account for Track messages before confirmation existed, your Slack messages are paused until you confirm it once. Track tells you in your inbox, and Track settings, Notifications shows a Confirm your Slack account button that sends the usual confirmation message to Slack. When you confirm, new notifications go to Slack again. The confirmation screen now shows the Slack workspace name as Slack reports it, next to the account.',
      es: 'Si vinculaste tu cuenta de Slack para los mensajes de Track antes de que existiera la confirmación, tus mensajes de Slack quedan en pausa hasta que la confirmes una vez. Track te avisa en tu bandeja, y Ajustes de Track, Avisos muestra un botón Confirmar tu cuenta de Slack que manda a Slack el mensaje de confirmación de siempre. Cuando confirmás, los avisos nuevos vuelven a llegar a Slack. La pantalla de confirmación ahora muestra el nombre del workspace de Slack tal como lo informa Slack, al lado de la cuenta.',
      pt: 'Se você vinculou sua conta do Slack para as mensagens do Track antes de existir a confirmação, suas mensagens do Slack ficam pausadas até você confirmar uma vez. O Track avisa na sua caixa de entrada, e Configurações do Track, Avisos mostra um botão Confirmar sua conta do Slack que envia ao Slack a mensagem de confirmação de sempre. Quando você confirma, os avisos novos voltam a chegar ao Slack. A tela de confirmação agora mostra o nome do workspace do Slack como o Slack informa, ao lado da conta.',
    },
  ],
} satisfies ChangelogEntry;
