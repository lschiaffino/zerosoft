import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1314-crm-field-types-textarea-datetime',
  date: '2026-11-29',
  title: {
    en: 'CRM: multi-line text and date-and-time properties',
    es: 'CRM: propiedades de texto de varias líneas y de fecha y hora',
    pt: 'CRM: propriedades de texto de várias linhas e de data e hora',
  },
  items: [
    {
      product: 'crm',
      en: 'Custom properties can now be multi-line text or date and time. Line breaks are kept, and a date and time shows in each person’s time zone, is edited in your local time and filters by day. CSV imports read them, and the HubSpot import and two-way sync bring HubSpot’s multi-line text and date-and-time properties over with these types.',
      es: 'Las propiedades propias ahora pueden ser texto de varias líneas o fecha y hora. Los saltos de línea se conservan, y una fecha y hora se ve en la zona horaria de cada persona, se edita en tu hora local y se filtra por día. El import CSV las lee, y el import y el sync de dos vías con HubSpot traen sus propiedades de texto de varias líneas y de fecha y hora con estos tipos.',
      pt: 'As propriedades personalizadas agora podem ser texto de várias linhas ou data e hora. As quebras de linha são mantidas, e uma data e hora aparece no fuso horário de cada pessoa, é editada no seu horário local e se filtra por dia. A importação CSV as lê, e a importação e o sync bidirecional com o HubSpot trazem as propriedades de texto de várias linhas e de data e hora com esses tipos.',
    },
  ],
} satisfies ChangelogEntry;
