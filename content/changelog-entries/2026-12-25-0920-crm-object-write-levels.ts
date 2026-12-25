import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-crm-object-write-levels',
  date: '2026-12-25',
  title: {
    en: 'CRM: edit and delete levels per object',
    es: 'CRM: niveles de edición y borrado por objeto',
    pt: 'CRM: níveis de edição e exclusão por objeto',
  },
  items: [
    {
      product: 'crm',
      en: 'In CRM settings › Access, By object gives contacts, companies, deals, leads and tickets their own edit and delete level for members, like the per-object permissions in HubSpot. For example, members can edit every contact and company but only their own deals, and delete no tickets. Objects left on Same as above keep the level for everyone. An exception for one person still wins, and nobody edits or deletes more than they can see. It applies to the record page, bulk edits, merges and API keys created by members.',
      es: 'En Ajustes del CRM › Acceso, Por objeto les da a contactos, empresas, deals, leads y tickets su propio nivel de edición y borrado para los members, como los permisos por objeto de HubSpot. Por ejemplo, los members pueden editar todos los contactos y empresas pero solo sus deals, y no borrar tickets. Los objetos que quedan en Igual que arriba siguen con el nivel de todos. La excepción de una persona sigue mandando, y nadie edita ni borra más de lo que ve. Vale para la ficha, la edición en masa, la combinación y las API keys que crean los members.',
      pt: 'Em Configurações do CRM › Acesso, Por objeto dá a contatos, empresas, negócios, leads e tickets seu próprio nível de edição e exclusão para os members, como as permissões por objeto do HubSpot. Por exemplo, os members podem editar todos os contatos e empresas mas só os seus negócios, e não excluir tickets. Os objetos que ficam em Igual ao de cima continuam com o nível de todos. A exceção de uma pessoa continua valendo, e ninguém edita nem exclui mais do que vê. Vale para a página do registro, a edição em massa, a mesclagem e as API keys criadas pelos members.',
    },
  ],
} satisfies ChangelogEntry;
