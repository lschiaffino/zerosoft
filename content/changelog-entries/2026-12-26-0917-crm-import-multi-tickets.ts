import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-0917-crm-import-multi-tickets',
  date: '2026-12-26',
  title: {
    en: 'CRM: tickets in the multi-object import',
    es: 'CRM: tickets en el import de varios objetos',
    pt: 'CRM: tickets na importação de vários objetos',
  },
  items: [
    {
      product: 'crm',
      en: 'The "Several objects" import also takes ticket columns. Each row with them creates a ticket associated with the row\'s contact and company. Columns that name the ticket, like "Ticket name" or "Ticket status" in HubSpot exports, are mapped on their own.',
      es: 'El import de "Varios objetos" también toma columnas de tickets. Cada fila que las trae crea un ticket asociado al contacto y a la empresa de la fila. Las columnas que nombran al ticket, como "Ticket name" o "Ticket status" de los exports de HubSpot, se asignan solas.',
      pt: 'A importação de "Vários objetos" também aceita colunas de tickets. Cada linha com elas cria um ticket associado ao contato e à empresa da linha. As colunas que nomeiam o ticket, como "Ticket name" ou "Ticket status" das exportações do HubSpot, são associadas sozinhas.',
    },
  ],
} satisfies ChangelogEntry;
