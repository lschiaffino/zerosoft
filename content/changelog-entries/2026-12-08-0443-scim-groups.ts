import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-scim-groups',
  date: '2026-12-08',
  title: {
    en: 'SCIM groups become Track teams',
    es: 'Los grupos de SCIM son equipos de Track',
    pt: 'Os grupos do SCIM viram equipes do Track',
  },
  items: [
    {
      product: 'track',
      en: 'With a zerosoft Enterprise license, Okta (Push Groups) and Microsoft Entra can now send groups over SCIM. Each group is a Track team in the workspace: a new group creates a private team, so only the people in the group see it, and a group with the same name as an existing team links to that team and keeps its visibility. Adding or removing people in the identity provider adds them to or removes them from the team, and renaming the group renames the team. Deleting the group only unlinks it: the team, its issues and its members stay. Every change shows in the Track audit log as SCIM. Not yet tried against a live Okta or Entra tenant.',
      es: 'Con una licencia zerosoft Enterprise, Okta (Push Groups) y Microsoft Entra ya pueden mandar grupos por SCIM. Cada grupo es un equipo de Track del workspace: un grupo nuevo crea un equipo privado, así solo lo ven las personas del grupo, y un grupo con el mismo nombre que un equipo que ya existe se vincula a ese equipo y conserva su visibilidad. Sumar o sacar personas en el proveedor de identidad las suma o las saca del equipo, y renombrar el grupo renombra el equipo. Borrar el grupo solo lo desvincula: el equipo, sus issues y sus miembros quedan. Cada cambio queda en el audit log de Track como SCIM. Todavía no se probó contra un tenant real de Okta o Entra.',
      pt: 'Com uma licença zerosoft Enterprise, o Okta (Push Groups) e o Microsoft Entra já podem mandar grupos por SCIM. Cada grupo é uma equipe do Track no workspace: um grupo novo cria uma equipe privada, então só as pessoas do grupo a veem, e um grupo com o mesmo nome de uma equipe que já existe se vincula a ela e mantém a visibilidade. Adicionar ou remover pessoas no provedor de identidade as adiciona ou remove da equipe, e renomear o grupo renomeia a equipe. Apagar o grupo só desvincula: a equipe, os issues e os membros continuam. Cada mudança fica no audit log do Track como SCIM. Ainda não foi testado em um tenant real de Okta ou Entra.',
    },
  ],
} satisfies ChangelogEntry;
