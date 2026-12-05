import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-0304-crm-bulk-datetime',
  date: '2026-12-05',
  title: {
    en: 'CRM: bulk edit date-and-time properties',
    es: 'CRM: edición en masa de propiedades de fecha y hora',
    pt: 'CRM: edição em massa de propriedades de data e hora',
  },
  items: [
    {
      product: 'crm',
      en: 'Bulk edit in the contacts, companies and deals tables now includes date-and-time custom properties. You pick the date and time in your local time and every selected record gets the same moment.',
      es: 'La edición en masa de las tablas de contactos, empresas y deals ahora incluye las propiedades propias de fecha y hora. Elegís la fecha y la hora en tu hora local y todos los registros elegidos quedan con el mismo momento.',
      pt: 'A edição em massa das tabelas de contatos, empresas e negócios agora inclui as propriedades personalizadas de data e hora. Você escolhe a data e a hora no seu horário local e todos os registros selecionados ficam com o mesmo momento.',
    },
  ],
} satisfies ChangelogEntry;
