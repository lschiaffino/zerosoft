import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-0916-crm-trash-leads-tickets',
  date: '2026-12-14',
  title: {
    en: 'CRM: deleted leads and tickets go to the recycle bin',
    es: 'CRM: los leads y tickets borrados van a la papelera',
    pt: 'CRM: leads e tickets excluídos vão para a lixeira',
  },
  items: [
    {
      product: 'crm',
      en: 'Deleting a lead or a ticket now moves it to the recycle bin with its notes, tasks and calls, as with contacts, companies and deals. The recycle bin has Lead and Ticket tabs, and Restore brings the record back as it was for 90 days. If its stage was deleted in the meantime, it comes back in the first open stage. Undoing an import also sends its tickets to the recycle bin.',
      es: 'Borrar un lead o un ticket ahora lo manda a la papelera con sus notas, tareas y llamadas, como con contactos, empresas y deals. La papelera tiene pestañas de Leads y Tickets, y Restaurar devuelve el registro como estaba durante 90 días. Si mientras tanto se borró su etapa, vuelve en la primera etapa abierta. Deshacer un import también manda sus tickets a la papelera.',
      pt: 'Excluir um lead ou um ticket agora o manda para a lixeira com suas notas, tarefas e ligações, como com contatos, empresas e negócios. A lixeira tem abas de Leads e Tickets, e Restaurar traz o registro de volta como estava durante 90 dias. Se a etapa dele foi excluída nesse meio-tempo, ele volta na primeira etapa aberta. Desfazer uma importação também manda os tickets dela para a lixeira.',
    },
  ],
} satisfies ChangelogEntry;
