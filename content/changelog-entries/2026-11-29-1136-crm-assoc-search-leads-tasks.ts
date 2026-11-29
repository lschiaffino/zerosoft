import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1136-crm-assoc-search-leads-tasks',
  date: '2026-11-29',
  title: {
    en: 'CRM: search every record when associating from a lead or a task',
    es: 'CRM: buscar entre todos los registros al asociar desde un lead o una tarea',
    pt: 'CRM: buscar entre todos os registros ao associar a partir de um lead ou de uma tarefa',
  },
  items: [
    {
      product: 'crm',
      en: 'Adding a contact or company to a lead, a contact, company or deal to a task, or a parent to a company now searches every record you can see as you type, like the contact, company and deal pages. Before, it only looked through the first few hundred.',
      es: 'Agregar un contacto o una empresa a un lead, un contacto, una empresa o un deal a una tarea, o la empresa madre a una empresa, ahora busca entre todos los registros que ves mientras escribís, como en las fichas de contactos, empresas y deals. Antes solo miraba los primeros cientos.',
      pt: 'Adicionar um contato ou uma empresa a um lead, um contato, uma empresa ou um negócio a uma tarefa, ou a empresa mãe a uma empresa, agora busca entre todos os registros que você vê enquanto digita, como nas páginas de contatos, empresas e negócios. Antes só olhava as primeiras centenas.',
    },
  ],
} satisfies ChangelogEntry;
