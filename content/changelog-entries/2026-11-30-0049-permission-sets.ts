import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-permission-sets',
  date: '2026-11-30',
  title: {
    en: 'Permission sets: give the same per-app permissions to several people or a team',
    es: 'Conjuntos de permisos: los mismos permisos por app para varias personas o un equipo',
    pt: 'Conjuntos de permissões: as mesmas permissões por app para várias pessoas ou uma equipe',
  },
  items: [
    {
      product: 'platform',
      en: 'In Settings › Members and permissions, admins can now create permission sets: a name and the per-app permissions it gives, such as "Can invite to Lines". Assign a set to members or to a team made in Members, and everyone in it gets those permissions while they use the app. Leaving the team or the workspace takes them away. In each person\'s grid, permissions that come from a set show as checked and say which set they come from. An admin can only build, edit or assign sets with apps they have. Every change goes in the audit log.',
      es: 'En Ajustes › Miembros y permisos, los admins ahora pueden crear conjuntos de permisos: un nombre y los permisos por app que da, como "Puede invitar a Lines". Se asigna a members o a un equipo de Miembros, y cada uno los tiene mientras usa la app. Salir del equipo o del workspace se los saca. En la grilla de cada persona, lo que viene de un conjunto se ve marcado y dice de qué conjunto viene. Un admin solo arma, edita o asigna conjuntos con apps que tiene. Cada cambio queda en el registro.',
      pt: 'Em Ajustes › Membros e permissões, os admins agora podem criar conjuntos de permissões: um nome e as permissões por app que ele dá, como "Pode convidar para Lines". Atribua a members ou a uma equipe de Membros, e cada um as tem enquanto usa o app. Sair da equipe ou do workspace tira as permissões. Na grade de cada pessoa, o que vem de um conjunto aparece marcado e diz de qual conjunto vem. Um admin só monta, edita ou atribui conjuntos com apps que tem. Cada mudança fica no registro.',
    },
  ],
} satisfies ChangelogEntry;
