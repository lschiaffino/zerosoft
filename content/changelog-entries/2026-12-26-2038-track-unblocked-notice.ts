import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-2038-track-unblocked-notice',
  date: '2026-12-26',
  title: {
    en: 'Track: a notice when your issue is no longer blocked',
    es: 'Track: un aviso cuando tu issue ya no está bloqueado',
    pt: 'Track: um aviso quando seu issue não está mais bloqueado',
  },
  items: [
    {
      product: 'track',
      en: 'When someone completes or cancels an issue that was blocking another one, the people subscribed to the blocked issue get a notice in the Priority tab of the Inbox that says what was closed. If the issue has other open blockers, the notice waits for the last one. Email, push and Slack follow your "status changes" setting.',
      es: 'Cuando alguien termina o cancela un issue que bloqueaba a otro, quienes siguen el issue bloqueado reciben un aviso en la pestaña Priority del Inbox que dice qué se cerró. Si el issue tiene otros bloqueos abiertos, el aviso espera al último. El email, el push y Slack siguen tu preferencia de "cambios de estado".',
      pt: 'Quando alguém conclui ou cancela um issue que bloqueava outro, quem segue o issue bloqueado recebe um aviso na aba Priority do Inbox dizendo o que foi fechado. Se o issue tem outros bloqueios abertos, o aviso espera o último. E-mail, push e Slack seguem a sua preferência de "mudanças de status".',
    },
    {
      product: 'track',
      en: 'If the blocking issue belongs to a private team you are not in, the notice says the blocker was closed without naming it.',
      es: 'Si el issue que bloqueaba es de un team privado al que no entrás, el aviso dice que se cerró el bloqueo sin nombrarlo.',
      pt: 'Se o issue que bloqueava é de um team privado do qual você não faz parte, o aviso diz que o bloqueio foi fechado sem dar o nome.',
    },
  ],
} satisfies ChangelogEntry;
