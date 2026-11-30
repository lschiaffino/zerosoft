import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-1510-email-retry-leftovers',
  date: '2026-11-30',
  title: {
    en: 'Send and Track: notification emails retry more carefully',
    es: 'Send y Track: los emails de aviso se reintentan con más cuidado',
    pt: 'Send e Track: os emails de aviso são reenviados com mais cuidado',
  },
  items: [
    {
      product: 'send',
      en: 'When the hourly summary of link activity can\'t reach someone, only that person gets it again later, and the in-app notice is not repeated. Before, everyone got the summary a second time.',
      es: 'Cuando el resumen por hora de la actividad de un link no le llega a alguien, se le vuelve a mandar solo a esa persona, y el aviso en la app no se repite. Antes, todos recibían el resumen otra vez.',
      pt: 'Quando o resumo por hora da atividade de um link não chega a alguém, só essa pessoa o recebe de novo depois, e o aviso no app não se repete. Antes, todos recebiam o resumo outra vez.',
    },
    {
      product: 'track',
      en: 'When the email provider asks us to slow down, Track\'s notification emails wait for the next minute instead of holding up the rest.',
      es: 'Cuando el proveedor de email pide bajar el ritmo, los emails de aviso de Track esperan al minuto siguiente en lugar de demorar al resto.',
      pt: 'Quando o provedor de email pede para diminuir o ritmo, os emails de aviso do Track esperam o minuto seguinte em vez de atrasar o resto.',
    },
  ],
} satisfies ChangelogEntry;
