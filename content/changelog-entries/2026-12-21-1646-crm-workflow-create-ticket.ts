import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-1646-crm-workflow-create-ticket',
  date: '2026-12-21',
  title: {
    en: 'CRM: workflows can create tickets',
    es: 'CRM: los workflows pueden crear tickets',
    pt: 'CRM: os workflows podem criar tickets',
  },
  items: [
    {
      product: 'crm',
      en: 'Workflows have a new action, Create a ticket, like Create record in HubSpot. Pick the ticket pipeline, a stage (or leave the first open one) and a priority, and name the ticket with the record properties. The ticket is linked to the contact, company and deal of the enrolled record and gets the record owner. For example, open an onboarding ticket when a deal is won, or a support ticket when a form is submitted.',
      es: 'Los workflows tienen una acción nueva, Crear un ticket, como Crear registro de HubSpot. Elegís el pipeline de tickets, una etapa (o dejás la primera abierta) y una prioridad, y nombrás el ticket con las propiedades del registro. El ticket queda asociado al contacto, la empresa y el deal del registro inscripto y toma el owner del registro. Por ejemplo, abrir un ticket de onboarding cuando se gana un deal, o uno de soporte cuando se envía un formulario.',
      pt: 'Os workflows têm uma ação nova, Criar um ticket, como Criar registro do HubSpot. Você escolhe o pipeline de tickets, uma etapa (ou deixa a primeira aberta) e uma prioridade, e nomeia o ticket com as propriedades do registro. O ticket fica associado ao contato, à empresa e ao negócio do registro inscrito e recebe o responsável do registro. Por exemplo, abrir um ticket de onboarding quando um negócio é ganho, ou um de suporte quando um formulário é enviado.',
    },
  ],
} satisfies ChangelogEntry;
