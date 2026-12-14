import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-0110-crm-tickets-import',
  date: '2026-12-14',
  title: {
    en: 'CRM Tickets: import from CSV',
    es: 'Tickets del CRM: import desde CSV',
    pt: 'Tickets do CRM: importação de CSV',
  },
  items: [
    {
      product: 'crm',
      en: 'Settings › Import and export can now import tickets from a CSV, including a HubSpot ticket export. Name, description, stage, priority, source, owner, contact email and company are mapped automatically; stage, priority and source are matched by name, the contact is linked by email (or created) and the company by name or domain. A Record ID column updates existing tickets instead of creating new ones. Imports respect record visibility and field permissions, and appear in the import history, where they can be undone.',
      es: 'Ajustes › Importar y exportar ahora importa tickets desde un CSV, también el export de tickets de HubSpot. Nombre, descripción, etapa, prioridad, fuente, owner, email del contacto y empresa se mapean solos; etapa, prioridad y fuente se buscan por nombre, el contacto se vincula por email (o se crea) y la empresa por nombre o dominio. Una columna Record ID actualiza los tickets que ya existen en vez de crear nuevos. El import respeta la visibilidad de registros y los permisos por campo, y queda en el historial de imports, donde se puede deshacer.',
      pt: 'Configurações › Importar e exportar agora importa tickets de um CSV, inclusive a exportação de tickets do HubSpot. Nome, descrição, etapa, prioridade, origem, responsável, email do contato e empresa são mapeados sozinhos; etapa, prioridade e origem são buscadas pelo nome, o contato é vinculado pelo email (ou criado) e a empresa pelo nome ou domínio. Uma coluna Record ID atualiza os tickets que já existem em vez de criar novos. A importação respeita a visibilidade dos registros e as permissões por campo, e fica no histórico de importações, onde dá para desfazer.',
    },
  ],
} satisfies ChangelogEntry;
