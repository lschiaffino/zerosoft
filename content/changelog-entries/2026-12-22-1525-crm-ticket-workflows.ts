import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-1525-crm-ticket-workflows',
  date: '2026-12-22',
  title: {
    en: 'CRM: workflows for tickets',
    es: 'CRM: workflows para tickets',
    pt: 'CRM: workflows para tickets',
  },
  items: [
    {
      product: 'crm',
      en: 'Workflows now start from tickets, like the ticket-based workflows in HubSpot. Pick Ticket created, Ticket property changed (for example, priority changes to urgent), Ticket stage changed or Ticket closed, filter and branch on ticket properties, and let the actions set a ticket property, rotate the ticket owner, notify the owner with a link to the ticket or create a task that hangs from the ticket and its contact. Task titles and messages can use {{ticket.name}}.',
      es: 'Los workflows ahora arrancan desde tickets, como los workflows de tickets de HubSpot. Elegí Ticket creado, Propiedad del ticket cambiada (por ejemplo, la prioridad pasa a urgente), Etapa del ticket cambiada o Ticket cerrado, filtrá y abrí ramas por propiedades del ticket, y dejá que las acciones cambien una propiedad del ticket, roten su owner, avisen al owner con el link al ticket o creen una tarea colgada del ticket y de su contacto. Los títulos de tareas y los mensajes aceptan {{ticket.name}}.',
      pt: 'Os workflows agora começam a partir de tickets, como os workflows de tickets do HubSpot. Escolha Ticket criado, Propriedade do ticket alterada (por exemplo, a prioridade passa para urgente), Etapa do ticket alterada ou Ticket fechado, filtre e abra ramos por propriedades do ticket, e deixe as ações mudarem uma propriedade do ticket, rodarem o proprietário, avisarem o proprietário com o link do ticket ou criarem uma tarefa ligada ao ticket e ao seu contato. Títulos de tarefas e mensagens aceitam {{ticket.name}}.',
    },
  ],
} satisfies ChangelogEntry;
