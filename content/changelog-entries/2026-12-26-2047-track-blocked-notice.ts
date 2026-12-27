import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-2047-track-blocked-notice',
  date: '2026-12-26',
  title: {
    en: 'Track: a notice when someone marks your issue as blocked',
    es: 'Track: un aviso cuando alguien marca tu issue como bloqueado',
    pt: 'Track: um aviso quando alguém marca seu issue como bloqueado',
  },
  items: [
    {
      product: 'track',
      en: 'When someone marks an issue you follow as blocked by another open issue, you get a notice in the Priority tab of the Inbox with the issue that blocks it and who did it.',
      es: 'Cuando alguien marca un issue que seguís como bloqueado por otro issue abierto, recibís un aviso en la pestaña Priority del Inbox con el issue que lo bloquea y quién lo hizo.',
      pt: 'Quando alguém marca um issue que você segue como bloqueado por outro issue aberto, você recebe um aviso na aba Priority do Inbox com o issue que o bloqueia e quem fez isso.',
    },
    {
      product: 'track',
      en: 'Removing that blocking relation also tells you the issue is no longer blocked, if no other open issue blocks it.',
      es: 'Quitar esa relación de bloqueo también te avisa que el issue ya no está bloqueado, si no lo bloquea ningún otro issue abierto.',
      pt: 'Remover essa relação de bloqueio também avisa que o issue não está mais bloqueado, se nenhum outro issue aberto o bloqueia.',
    },
  ],
} satisfies ChangelogEntry;
