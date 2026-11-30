import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-per-app-permissions',
  date: '2026-11-30',
  title: {
    en: 'Permissions per app: invite to one app or manage who uses it, without being an admin',
    es: 'Permisos por app: invitar a una app o gestionar quién la usa, sin ser admin',
    pt: 'Permissões por app: convidar para um app ou gerenciar quem o usa, sem ser admin',
  },
  items: [
    {
      product: 'platform',
      en: 'When you open a person in Settings › Members and permissions, a grid shows each app they use and what they can do in it. For any app, an admin can now give a member "Can invite to" that app, or "Manages who uses" it. With the second one, the member invites people to that app and gives or removes it for other members from the Members page, without seeing or changing anything else. Invitees always join as members with only those apps. Permissions stop counting as soon as the person loses the app, including through the workspace app rules, and removing an app removes its permissions. An invitation from a member stops working if that member loses the permission or leaves. Every change goes in the audit log.',
      es: 'Al abrir una persona en Ajustes › Miembros y permisos, una grilla muestra cada app que usa y qué puede hacer en ella. Para cualquier app, un admin ahora le puede dar a un member "Puede invitar a" esa app o "Gestiona quién usa" esa app. Con lo segundo, el member invita gente a esa app y se la da o se la quita a otros members desde Miembros, sin ver ni cambiar nada más. Quien entra por su invitación es siempre member y solo con esas apps. Los permisos dejan de valer apenas la persona pierde la app, también por las reglas de Apps del workspace, y quitarle una app le saca sus permisos de esa app. La invitación de un member deja de servir si pierde el permiso o se va. Cada cambio queda en el registro.',
      pt: 'Ao abrir uma pessoa em Ajustes › Membros e permissões, uma grade mostra cada app que ela usa e o que pode fazer nele. Para qualquer app, um admin agora pode dar a um member "Pode convidar para" esse app ou "Gerencia quem usa" esse app. Com o segundo, o member convida pessoas para esse app e dá ou tira esse app de outros members em Membros, sem ver nem mudar mais nada. Quem entra pelo convite é sempre member e só com esses apps. As permissões deixam de valer assim que a pessoa perde o app, inclusive pelas regras de Apps do workspace, e tirar um app tira as permissões dele. O convite de um member deixa de valer se ele perde a permissão ou sai. Cada mudança fica no registro.',
    },
  ],
} satisfies ChangelogEntry;
