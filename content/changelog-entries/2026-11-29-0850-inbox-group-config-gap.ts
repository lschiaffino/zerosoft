import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-0850-inbox-group-config-gap',
  date: '2026-11-29',
  title: {
    en: 'Inbox: groups open even when the WhatsApp setup is incomplete',
    es: 'Inbox: los grupos se abren aunque la configuración de WhatsApp esté incompleta',
    pt: 'Inbox: os grupos abrem mesmo com a configuração do WhatsApp incompleta',
  },
  items: [
    {
      product: 'inbox',
      en: 'A WhatsApp group in Inbox opens with its messages and settings even when the account setup has a gap. When you then try to change something, the error says what is missing: the WhatsApp server is not set up, or the account needs to be linked again.',
      es: 'Un grupo de WhatsApp en Inbox se abre con sus mensajes y sus ajustes aunque a la configuración de la cuenta le falte algo. Si después intentás cambiar algo, el error dice qué falta: el servidor de WhatsApp no está configurado o hay que volver a vincular la cuenta.',
      pt: 'Um grupo do WhatsApp no Inbox abre com as mensagens e os ajustes mesmo quando falta algo na configuração da conta. Se você tentar mudar algo depois, o erro diz o que falta: o servidor do WhatsApp não está configurado ou é preciso vincular a conta de novo.',
    },
  ],
} satisfies ChangelogEntry;
