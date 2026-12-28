import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-0225-crm-timeline-app-events',
  date: '2026-12-15',
  title: {
    en: 'CRM: events from your own apps on the timeline',
    es: 'CRM: eventos de tus propias apps en el timeline',
    pt: 'CRM: eventos dos seus próprios apps no timeline',
  },
  items: [
    {
      product: 'crm',
      en: 'Your billing, support or product systems can now write events to the timeline of a contact, company or deal through the API (POST /api/v1/crm/timeline-events), like HubSpot timeline events: the app name, a title, text, up to 20 details and a link back to the app. A contact can be found by email, and sending the same externalId again updates the event instead of adding another. Events show up in the Activity tab with their own checkbox in the filter, only for people who can see that record.',
      es: 'Tus sistemas de facturación, soporte o producto ahora pueden escribir eventos en el timeline de un contacto, una empresa o un deal por la API (POST /api/v1/crm/timeline-events), como los timeline events de HubSpot: el nombre de la app, un título, texto, hasta 20 datos y un link de vuelta a la app. Un contacto se puede buscar por email, y mandar otra vez el mismo externalId actualiza el evento en vez de sumar otro. Los eventos salen en la pestaña Actividad con su propia casilla en el filtro, solo para quien ve ese registro.',
      pt: 'Seus sistemas de cobrança, suporte ou produto agora podem escrever eventos no timeline de um contato, uma empresa ou um negócio pela API (POST /api/v1/crm/timeline-events), como os timeline events do HubSpot: o nome do app, um título, texto, até 20 dados e um link de volta ao app. Um contato pode ser encontrado pelo email, e enviar de novo o mesmo externalId atualiza o evento em vez de criar outro. Os eventos aparecem na aba Atividade com sua própria caixa no filtro, só para quem vê esse registro.',
    },
  ],
} satisfies ChangelogEntry;
