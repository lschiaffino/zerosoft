import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-crm-import-date-order',
  date: '2026-12-27',
  title: {
    en: 'CRM: day-first dates in a CSV import land on the right day',
    es: 'CRM: las fechas con el día primero en un import de CSV caen en el día correcto',
    pt: 'CRM: datas com o dia primeiro numa importação de CSV caem no dia certo',
  },
  items: [
    {
      product: 'crm',
      en: 'When a CSV import has dates like 05/03/2026, CRM now looks at the whole column. If another row has a date that can only be day first, such as 25/03/2026, the column is read day first and 05/03/2026 becomes 5 March. Before, it became 3 May. This covers the close date of deals, the date of imported activities and date fields on contacts, companies, deals and tickets. A column with no such hint reads month first, as before.',
      es: 'Cuando un import de CSV trae fechas como 05/03/2026, el CRM ahora mira toda la columna. Si otra fila tiene una fecha que solo puede ser día primero, como 25/03/2026, la columna se lee con el día primero y 05/03/2026 queda como 5 de marzo. Antes quedaba como 3 de mayo. Vale para la fecha de cierre de los deals, la fecha de las actividades importadas y los campos de fecha de contactos, empresas, deals y tickets. Una columna sin esa pista se lee con el mes primero, como antes.',
      pt: 'Quando uma importação de CSV traz datas como 05/03/2026, o CRM agora olha a coluna inteira. Se outra linha tem uma data que só pode ser dia primeiro, como 25/03/2026, a coluna é lida com o dia primeiro e 05/03/2026 vira 5 de março. Antes virava 3 de maio. Vale para a data de fechamento dos negócios, a data das atividades importadas e os campos de data de contatos, empresas, negócios e tickets. Uma coluna sem essa pista é lida com o mês primeiro, como antes.',
    },
  ],
} satisfies ChangelogEntry;
