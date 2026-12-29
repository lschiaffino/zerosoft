import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-crm-tickets-api',
  date: '2026-12-29',
  title: {
    en: 'CRM: tickets in the public API',
    es: 'CRM: los tickets en la API pública',
    pt: 'CRM: os tickets na API pública',
  },
  items: [
    {
      product: 'crm',
      en: 'The public API now covers tickets, like HubSpot\'s tickets API: list them with the same filters as the ticket list (search, pipeline, stage, open or closed, priority, owner, contact, company, deal, list, the advanced filter and sort), create, read, update and delete them, and list ticket pipelines with their stages. An API key sees and edits only the tickets the person who made it can, field permissions apply, edits show in the record history and deleted tickets go to the recycle bin. Everything is in the API reference under CRM · Tickets.',
      es: 'La API pública ahora cubre los tickets, como la API de tickets de HubSpot: se listan con los mismos filtros que el listado de tickets (búsqueda, pipeline, etapa, abierto o cerrado, prioridad, owner, contacto, empresa, deal, lista, el filtro avanzado y el orden), se crean, se leen, se editan y se borran, y se listan los pipelines de tickets con sus etapas. Una API key ve y edita solo los tickets que puede la persona que la creó, valen los permisos por campo, las ediciones quedan en el historial del registro y los tickets borrados van a la papelera. Todo está en la referencia de la API, en CRM · Tickets.',
      pt: 'A API pública agora cobre os tickets, como a API de tickets do HubSpot: eles são listados com os mesmos filtros da listagem de tickets (busca, pipeline, etapa, aberto ou fechado, prioridade, responsável, contato, empresa, negócio, lista, o filtro avançado e a ordem), criados, lidos, editados e excluídos, e os pipelines de tickets são listados com suas etapas. Uma API key vê e edita só os tickets que a pessoa que a criou pode, valem as permissões por campo, as edições ficam no histórico do registro e os tickets excluídos vão para a lixeira. Está tudo na referência da API, em CRM · Tickets.',
    },
  ],
} satisfies ChangelogEntry;
