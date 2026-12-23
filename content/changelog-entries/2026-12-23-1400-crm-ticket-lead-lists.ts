import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-1400-crm-ticket-lead-lists',
  date: '2026-12-23',
  title: {
    en: 'CRM: lists of tickets and leads',
    es: 'CRM: listas de tickets y de leads',
    pt: 'CRM: listas de tickets e de leads',
  },
  items: [
    {
      product: 'crm',
      en: 'A new list can now hold tickets or leads, like the segments in HubSpot. Static lists take tickets or leads you search for on the list page. Active lists filter tickets by name, description, pipeline, stage, open or closed, priority, owner, created and closed date, and leads by name, stage, status, owner and created date, plus their custom properties and membership of another static list of the same object.',
      es: 'Una lista nueva ahora puede ser de tickets o de leads, como los segmentos de HubSpot. Las estáticas suman los tickets o leads que buscás en la página de la lista. Las activas filtran tickets por nombre, descripción, pipeline, etapa, abierto o cerrado, prioridad, owner, fecha de creación y de cierre, y leads por nombre, etapa, estado, owner y fecha de creación, además de sus propiedades propias y de estar en otra lista estática del mismo objeto.',
      pt: 'Uma lista nova agora pode ser de tickets ou de leads, como os segmentos do HubSpot. As estáticas recebem os tickets ou leads que você busca na página da lista. As ativas filtram tickets por nome, descrição, pipeline, etapa, aberto ou fechado, prioridade, proprietário, data de criação e de fechamento, e leads por nome, etapa, status, proprietário e data de criação, além das suas propriedades próprias e de estar em outra lista estática do mesmo objeto.',
    },
  ],
} satisfies ChangelogEntry;
