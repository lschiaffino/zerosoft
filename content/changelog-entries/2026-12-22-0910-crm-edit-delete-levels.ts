import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-0910-crm-edit-delete-levels',
  date: '2026-12-22',
  title: {
    en: 'CRM: choose who edits and who deletes, apart from who sees',
    es: 'CRM: elegí quién edita y quién borra, aparte de quién ve',
    pt: 'CRM: escolha quem edita e quem exclui, além de quem vê',
  },
  items: [
    {
      product: 'crm',
      en: 'In CRM settings › Access, admins now set what members can edit and what they can delete, like the View, Edit and Delete permissions in HubSpot: all records they see, their own and their team’s, only their own, or none. It never goes beyond what they see. A record someone can see but not edit opens with every property read-only, in the record page and the preview, and without Delete in its menu. It covers contacts, companies, deals and leads: properties, stage, owner, bulk edits (records they can’t edit stay as they were), merges, deletes, and API keys created by members. By default nothing changes: whoever sees a record can edit and delete it.',
      es: 'En Ajustes del CRM › Acceso, los admins ahora eligen qué pueden editar y qué pueden borrar los members, como los permisos Ver, Editar y Borrar de HubSpot: todos los que ven, los suyos y los de su equipo, solo los suyos, o ninguno. Nunca pasa de lo que ven. Un registro que alguien ve pero no puede editar se abre con todas las propiedades de solo lectura, en la ficha y en la vista previa, y sin Borrar en su menú. Vale para contactos, empresas, deals y leads: propiedades, etapa, owner, ediciones en masa (los que no puede editar quedan como estaban), combinaciones, borrados y las API keys que crean los members. Por defecto no cambia nada: quien ve un registro lo edita y lo borra.',
      pt: 'Em Configurações do CRM › Acesso, os admins agora escolhem o que os membros podem editar e o que podem excluir, como as permissões Ver, Editar e Excluir do HubSpot: todos os que veem, os seus e os da equipe, só os seus, ou nenhum. Nunca passa do que veem. Um registro que alguém vê mas não pode editar abre com todas as propriedades somente leitura, na página do registro e na prévia, e sem Excluir no menu. Vale para contatos, empresas, negócios e leads: propriedades, etapa, responsável, edições em massa (os que não pode editar ficam como estavam), mesclagens, exclusões e as chaves de API criadas por membros. Por padrão nada muda: quem vê um registro o edita e o exclui.',
    },
  ],
} satisfies ChangelogEntry;
