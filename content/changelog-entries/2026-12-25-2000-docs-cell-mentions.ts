import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-2000-docs-cell-mentions',
  date: '2026-12-25',
  title: {
    en: 'Docs: mention people and dates inside a table cell',
    es: 'Docs: mencioná personas y fechas dentro de una celda',
    pt: 'Docs: mencione pessoas e datas dentro de uma célula',
  },
  items: [
    {
      product: 'docs',
      en: 'Type @ in a cell of a simple table to mention someone from your workspace, who gets a notification. @today, @tomorrow or a date puts the date in the cell, and "@remind tomorrow 9am" sets a reminder that arrives in the app and by email.',
      es: 'Escribí @ en una celda de una tabla simple para mencionar a alguien de tu workspace, que recibe un aviso. @hoy, @mañana o una fecha ponen la fecha en la celda, y "@recordar mañana 9am" deja un recordatorio que llega por la app y por email.',
      pt: 'Digite @ em uma célula de uma tabela simples para mencionar alguém do seu workspace, que recebe um aviso. @hoje, @amanhã ou uma data colocam a data na célula, e "@lembrar amanhã 9am" deixa um lembrete que chega pelo app e por email.',
    },
  ],
} satisfies ChangelogEntry;
