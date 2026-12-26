import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-0120-crm-workflow-long-delays',
  date: '2026-12-20',
  title: {
    en: 'CRM: workflow waits of up to a year',
    es: 'CRM: esperas de workflow de hasta un año',
    pt: 'CRM: esperas de workflow de até um ano',
  },
  items: [
    {
      product: 'crm',
      en: 'A wait in a workflow can now last up to 365 days (it was 30), and so can the time limit of a wait for an event. Asking for more no longer gets cut to 30 days without notice: the field says the wait goes up to 365 days.',
      es: 'Una espera dentro de un workflow ahora puede durar hasta 365 días (antes 30), y lo mismo el tope de una espera por un evento. Pedir más ya no se corta en 30 días sin avisar: el campo dice que la espera llega hasta 365 días.',
      pt: 'Uma espera dentro de um workflow agora pode durar até 365 dias (antes eram 30), e o mesmo vale para o limite de uma espera por um evento. Pedir mais não é mais cortado em 30 dias sem aviso: o campo diz que a espera vai até 365 dias.',
    },
  ],
} satisfies ChangelogEntry;
