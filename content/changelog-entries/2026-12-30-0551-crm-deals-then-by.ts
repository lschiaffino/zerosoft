import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-crm-deals-then-by',
  date: '2026-12-30',
  title: {
    en: 'CRM: sort the deals table by one column, then by another',
    es: 'CRM: ordená la tabla de deals por una columna y después por otra',
    pt: 'CRM: ordene a tabela de negócios por uma coluna e depois por outra',
  },
  items: [
    {
      product: 'crm',
      en: 'Next to Sort by in the deals table there is now a Then by menu. Pick Amount and then Close date, and deals with the same amount come in order of close date. Any column you can sort by works, custom properties and owner included. The second sort stays in the link and is saved with the view. It appears once the first sort is something other than Newest or Oldest.',
      es: 'Al lado de Ordenar por, en la tabla de deals, ahora hay un menú Después por. Elegí Monto y después Fecha de cierre, y los deals con el mismo monto salen en orden de fecha de cierre. Sirve cualquier columna que se pueda ordenar, incluidas las propiedades personalizadas y el responsable. El segundo orden queda en el link y se guarda con la vista. Aparece cuando el primer orden no es Más nuevos ni Más viejos.',
      pt: 'Ao lado de Ordenar por, na tabela de negócios, agora há um menu Depois por. Escolha Valor e depois Data de fechamento, e os negócios com o mesmo valor aparecem em ordem de data de fechamento. Funciona com qualquer coluna que dá para ordenar, inclusive propriedades personalizadas e o responsável. A segunda ordem fica no link e é salva com a visualização. Ele aparece quando a primeira ordem não é Mais recentes nem Mais antigos.',
    },
  ],
} satisfies ChangelogEntry;
