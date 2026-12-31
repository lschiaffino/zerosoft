import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-crm-export-time-in-stage',
  date: '2026-12-31',
  title: {
    en: 'CRM: Time in stage now comes out in Export view',
    es: 'CRM: Tiempo en la etapa ahora sale en Exportar la vista',
    pt: 'CRM: Tempo na etapa agora sai em Exportar a visualização',
  },
  items: [
    {
      product: 'crm',
      en: 'If the deals table shows the Time in stage column, Export view now includes it in the CSV and Excel files, in the same place as in the table. It has the same number of days you see on screen, as a number you can sort and add up, and it is empty for won and lost deals. Before, the column was left out of the file.',
      es: 'Si la tabla de deals muestra la columna Tiempo en la etapa, Exportar la vista ahora la incluye en el CSV y el Excel, en el mismo lugar que en la tabla. Tiene los mismos días que ves en pantalla, como número para ordenar y sumar, y queda vacía en los deals ganados y perdidos. Antes la columna no salía en el archivo.',
      pt: 'Se a tabela de negócios mostra a coluna Tempo na etapa, Exportar a visualização agora a inclui no CSV e no Excel, no mesmo lugar que na tabela. Tem os mesmos dias que você vê na tela, como número para ordenar e somar, e fica vazia nos negócios ganhos e perdidos. Antes a coluna ficava de fora do arquivo.',
    },
  ],
} satisfies ChangelogEntry;
