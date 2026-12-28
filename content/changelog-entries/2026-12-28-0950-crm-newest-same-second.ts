import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-crm-newest-same-second',
  date: '2026-12-28',
  title: {
    en: 'CRM: Newest first and Oldest first keep the order records were created in',
    es: 'CRM: Más nuevos primero y Más viejos primero respetan el orden en que se crearon los registros',
    pt: 'CRM: Mais novos primeiro e Mais antigos primeiro respeitam a ordem em que os registros foram criados',
  },
  items: [
    {
      product: 'crm',
      en: 'Records created in the same second, such as the rows of a CSV import, came out shuffled when a list was sorted by Newest first or Oldest first. They now follow the order they were created in. This covers contacts, companies, deals, tickets, leads, custom object records and the records inside a list.',
      es: 'Los registros creados en el mismo segundo, como las filas de un import de CSV, salían mezclados cuando ordenabas una lista por Más nuevos primero o Más viejos primero. Ahora siguen el orden en que se crearon. Vale para contactos, empresas, deals, tickets, leads, registros de objetos personalizados y los registros dentro de una lista.',
      pt: 'Os registros criados no mesmo segundo, como as linhas de uma importação de CSV, saíam embaralhados quando você ordenava uma lista por Mais novos primeiro ou Mais antigos primeiro. Agora seguem a ordem em que foram criados. Vale para contatos, empresas, negócios, tickets, leads, registros de objetos personalizados e os registros dentro de uma lista.',
    },
  ],
} satisfies ChangelogEntry;
