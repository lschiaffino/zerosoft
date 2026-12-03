import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-admin-invites-recheck',
  date: '2026-11-30',
  title: {
    en: 'An admin\'s pending invites stop working if they leave or stop being an admin',
    es: 'Las invitaciones pendientes de un admin dejan de servir si se va o deja de ser admin',
    pt: 'Os convites pendentes de um admin deixam de valer se ele sai ou deixa de ser admin',
  },
  items: [
    {
      product: 'platform',
      en: 'When someone accepts an invitation, zerosoft now checks that whoever sent it can still send it: they are still in the workspace, still an admin, still have the apps the invitation gives, and have two-step verification if the workspace requires it. If not, the link no longer works. Another admin can resend it from Members, and from then on it counts as theirs. Invitations from the owner work as before.',
      es: 'Cuando alguien acepta una invitación, zerosoft ahora mira que quien la mandó todavía pueda mandarla: que siga en el workspace, que siga siendo admin, que tenga las apps que da la invitación y que tenga los dos pasos si el workspace los pide. Si no, el link deja de servir. Otro admin la puede reenviar desde Miembros, y desde ahí cuenta como suya. Las invitaciones del owner siguen igual.',
      pt: 'Quando alguém aceita um convite, o zerosoft agora confere se quem o mandou ainda pode mandá-lo: se continua no workspace, se continua admin, se tem os apps que o convite dá e se tem a verificação em duas etapas quando o workspace exige. Se não, o link deixa de valer. Outro admin pode reenviá-lo em Membros, e a partir daí ele conta como dele. Os convites do owner continuam iguais.',
    },
  ],
} satisfies ChangelogEntry;
