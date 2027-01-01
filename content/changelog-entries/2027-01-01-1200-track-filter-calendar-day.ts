import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-1200-track-filter-calendar-day',
  date: '2027-01-01',
  title: {
    en: 'Track: filter by a day, like "Created is today" or "Due is not today"',
    es: 'Track: filtrá por un día, como "Creado es hoy" o "Vencimiento no es hoy"',
    pt: 'Track: filtre por um dia, como "Criado é hoje" ou "Vencimento não é hoje"',
  },
  items: [
    {
      product: 'track',
      en: 'Date filters (due, start, created and updated) now have "is" and "is not" next to before and after, and the date menu starts with Today and Yesterday. "Created is today" shows what was opened today and "Updated is yesterday" what moved yesterday. "Due is not today" also keeps issues with no due date. Created and updated count by the day where you are, not by UTC, so an issue opened at 10 p.m. is still from today.',
      es: 'Los filtros de fecha (vencimiento, inicio, creado y actualizado) ahora tienen "es" y "no es" además de antes y después, y el menú de fechas arranca con Hoy y Ayer. "Creado es hoy" muestra lo que se abrió hoy y "Actualizado es ayer" lo que se movió ayer. "Vencimiento no es hoy" también deja los issues sin fecha. Creado y actualizado cuentan por el día donde estás, no por UTC: un issue abierto a las 22 sigue siendo de hoy.',
      pt: 'Os filtros de data (vencimento, início, criado e atualizado) agora têm "é" e "não é" além de antes e depois, e o menu de datas começa com Hoje e Ontem. "Criado é hoje" mostra o que foi aberto hoje e "Atualizado é ontem" o que mudou ontem. "Vencimento não é hoje" também mantém os issues sem data. Criado e atualizado contam pelo dia onde você está, não pelo UTC: um issue aberto às 22h continua sendo de hoje.',
    },
  ],
} satisfies ChangelogEntry;
