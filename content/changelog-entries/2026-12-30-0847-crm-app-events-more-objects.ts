import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-0847-crm-app-events-more-objects',
  date: '2026-12-30',
  title: {
    en: 'CRM: app events on leads, tickets and custom objects',
    es: 'CRM: eventos de apps en leads, tickets y objetos propios',
    pt: 'CRM: eventos de apps em leads, tickets e objetos personalizados',
  },
  items: [
    {
      product: 'crm',
      en: 'Your own apps can now write timeline events on leads, tickets and records of custom objects, as well as contacts, companies and deals, like HubSpot timeline events. Pass objectType lead, ticket or object_record to POST /api/v1/crm/timeline-events. The event shows in the record’s Activity tab with the app name, its details and the link back, can be hidden with the filter, is only visible to people who can see the record, and goes to the trash and comes back with it.',
      es: 'Tus apps ahora pueden escribir eventos en el timeline de leads, tickets y registros de objetos propios, además de contactos, empresas y deals, como los timeline events de HubSpot. Mandá objectType lead, ticket u object_record a POST /api/v1/crm/timeline-events. El evento sale en la pestaña Actividad de la ficha con el nombre de la app, sus datos y el link de vuelta, se puede esconder con el filtro, solo lo ve quien ve el registro, y va a la papelera y vuelve con él.',
      pt: 'Seus apps agora podem escrever eventos no timeline de leads, tickets e registros de objetos personalizados, além de contatos, empresas e negócios, como os timeline events do HubSpot. Envie objectType lead, ticket ou object_record para POST /api/v1/crm/timeline-events. O evento aparece na aba Atividade do registro com o nome do app, seus dados e o link de volta, pode ser escondido com o filtro, só quem vê o registro o vê, e vai para a lixeira e volta com ele.',
    },
  ],
} satisfies ChangelogEntry;
