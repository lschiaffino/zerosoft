import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-1710-track-slack-notice-workspace',
  date: '2026-11-30',
  title: {
    en: 'Track: the Slack confirmation notice opens the right workspace',
    es: 'Track: el aviso de confirmar Slack abre el workspace correcto',
    pt: 'Track: o aviso de confirmar o Slack abre o workspace certo',
  },
  items: [
    {
      product: 'track',
      en: 'The notice asking you to confirm your Slack account now knows which workspace it is about: if you are in a different one, the settings offer to switch to it. The notice is marked as read when there is nothing left to confirm, for example after Slack is disconnected or replaced, or after you become a guest.',
      es: 'El aviso que te pide confirmar tu cuenta de Slack ahora sabe de qué workspace es: si estás en otro, los ajustes te ofrecen cambiar a ese. El aviso queda como leído cuando ya no hay nada que confirmar, por ejemplo si se desconecta o se cambia el Slack, o si pasás a ser invitada.',
      pt: 'O aviso que pede para confirmar sua conta do Slack agora sabe de qual workspace é: se você está em outro, as configurações oferecem mudar para ele. O aviso fica como lido quando não há mais nada a confirmar, por exemplo depois que o Slack é desconectado ou trocado, ou quando você passa a ser convidada.',
    },
  ],
} satisfies ChangelogEntry;
