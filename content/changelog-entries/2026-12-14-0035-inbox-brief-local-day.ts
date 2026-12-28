import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-0035-inbox-brief-local-day',
  date: '2026-12-14',
  title: {
    en: 'Inbox: the summary of the day shows your day, also at night',
    es: 'Inbox: el resumen del día muestra tu día, también a la noche',
    pt: 'Inbox: o resumo do dia mostra o seu dia, também à noite',
  },
  items: [
    {
      product: 'inbox',
      en: 'The Today card at the top of the inbox comes with the page using the time zone of your browser. Before, in the evening in the Americas it showed tomorrow\'s date (the date in UTC) until the browser asked for it again.',
      es: 'La tarjeta Hoy arriba de la bandeja viene con la página usando la zona horaria de tu navegador. Antes, a la noche en América mostraba la fecha de mañana (la de UTC) hasta que el navegador la volvía a pedir.',
      pt: 'O cartão Hoje no topo da caixa vem com a página usando o fuso horário do seu navegador. Antes, à noite nas Américas ele mostrava a data de amanhã (a de UTC) até o navegador pedir de novo.',
    },
  ],
} satisfies ChangelogEntry;
