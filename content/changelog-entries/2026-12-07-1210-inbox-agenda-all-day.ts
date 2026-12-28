import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-1210-inbox-agenda-all-day',
  date: '2026-12-07',
  title: {
    en: 'Inbox: all-day events in your agenda',
    es: 'Inbox: los eventos de todo el día en tu agenda',
    pt: 'Inbox: os eventos de dia inteiro na sua agenda',
  },
  items: [
    {
      product: 'inbox',
      en: 'The agenda next to your inbox shows all-day events from your Google Calendar or Outlook at the top of each day they cover, and until when if they last several days.',
      es: 'La agenda al lado de la bandeja muestra arriba los eventos de todo el día de tu Google Calendar u Outlook, en cada día que cubren, y hasta cuándo si duran varios días.',
      pt: 'A agenda ao lado da caixa mostra em cima os eventos de dia inteiro do seu Google Agenda ou Outlook, em cada dia que cobrem, e até quando se duram vários dias.',
    },
    {
      product: 'inbox',
      en: 'Share availability no longer keeps loading when a connected calendar does not answer: after a few seconds it shows your free times with a notice that some busy times may be missing, and Try again. The same in Lines.',
      es: 'Compartir disponibilidad ya no queda cargando cuando un calendario conectado no contesta: a los pocos segundos muestra tus horarios libres con un aviso de que puede faltar algo ocupado, y Reintentar. Lo mismo en Lines.',
      pt: 'Compartilhar disponibilidade não fica mais carregando quando uma agenda conectada não responde: em poucos segundos mostra seus horários livres com um aviso de que pode faltar algum horário ocupado, e Tentar de novo. O mesmo no Lines.',
    },
  ],
} satisfies ChangelogEntry;
