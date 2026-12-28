import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-1419-crm-object-preview',
  date: '2026-12-12',
  title: {
    en: 'CRM: side preview for custom object records',
    es: 'CRM: vista previa lateral para los registros de objetos propios',
    pt: 'CRM: prévia lateral para os registros de objetos personalizados',
  },
  items: [
    {
      product: 'crm',
      en: 'Clicking a record name in a custom object table now opens it in a side panel, like contacts and deals. Edit its name, owner and properties in place (with the same field permissions as the record page), log a note, a call or a task, link contacts, companies and deals, and step to the previous or next record. Admins choose what the panel shows for each object in Settings › Data › Record preview, with a default preview and one per team view of the record page.',
      es: 'Un clic en el nombre de un registro en la tabla de un objeto propio ahora lo abre en un panel lateral, como contactos y deals. Editá ahí el nombre, el owner y las propiedades (con los mismos permisos por campo que la ficha), registrá una nota, una llamada o una tarea, vinculá contactos, empresas y deals y pasá al registro anterior o siguiente. Los admins eligen qué muestra el panel de cada objeto en Ajustes › Datos › Vista previa de registros, con una vista previa por defecto y una por cada vista de equipo de la ficha.',
      pt: 'Um clique no nome de um registro na tabela de um objeto personalizado agora o abre em um painel lateral, como contatos e negócios. Edite ali o nome, o responsável e as propriedades (com as mesmas permissões por campo do registro), registre uma nota, uma ligação ou uma tarefa, vincule contatos, empresas e negócios e passe para o registro anterior ou próximo. Os admins escolhem o que o painel mostra para cada objeto em Configurações › Dados › Pré-visualização de registros, com uma prévia padrão e uma para cada visão de equipe do registro.',
    },
  ],
} satisfies ChangelogEntry;
