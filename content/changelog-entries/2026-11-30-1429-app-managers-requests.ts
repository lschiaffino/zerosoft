import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-app-managers-requests',
  date: '2026-11-30',
  title: {
    en: 'Whoever manages an app answers access requests to it and handles their own invites',
    es: 'Quien gestiona una app responde los pedidos de acceso y maneja sus invitaciones',
    pt: 'Quem gerencia um app responde aos pedidos de acesso e cuida dos próprios convites',
  },
  items: [
    {
      product: 'platform',
      en: 'A member with "Manages who uses" an app now gets a notice when another member asks for that app. They answer it from the "Who uses" list in Members, giving access or declining. Requests from admins, and requests for other apps, still go only to the owner and admins. Members who can invite also see the invitations they sent and are still pending: they can resend or revoke them, but never see or change anyone else\'s.',
      es: 'Un member con "Gestiona quién usa" una app ahora recibe un aviso cuando otro member pide esa app. Lo responde desde la lista "Quién usa" de Miembros, dándole acceso o rechazándolo. Los pedidos de admins y los de otras apps siguen yendo solo al owner y a los admins. Los members que pueden invitar ven además las invitaciones que mandaron y siguen pendientes: las pueden reenviar o revocar, nunca ver ni tocar las de otras personas.',
      pt: 'Um member com "Gerencia quem usa" um app agora recebe um aviso quando outro member pede esse app. Ele responde na lista "Quem usa" de Membros, dando acesso ou recusando. Pedidos de admins e de outros apps continuam indo só para o owner e os admins. Members que podem convidar também veem os convites que mandaram e que seguem pendentes: podem reenviá-los ou revogá-los, nunca ver nem mexer nos de outras pessoas.',
    },
  ],
} satisfies ChangelogEntry;
