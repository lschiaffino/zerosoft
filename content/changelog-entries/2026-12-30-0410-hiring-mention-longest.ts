import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-0410-hiring-mention-longest',
  date: '2026-12-30',
  title: {
    en: 'Hiring: @Ana López no longer also notifies Ana',
    es: 'Hiring: @Ana López ya no le avisa también a Ana',
    pt: 'Hiring: @Ana López não avisa mais também a Ana',
  },
  items: [
    {
      product: 'hiring',
      en: 'When one teammate’s name is the start of another’s (Ana and Ana López), mentioning the longer name in a candidate note notified both. Now each @ goes to the longest name that matches, so only the person you meant gets the notification.',
      es: 'Cuando el nombre de alguien del equipo es el comienzo del de otra persona (Ana y Ana López), mencionar el más largo en una nota del candidato les avisaba a las dos. Ahora cada @ va al nombre más largo que coincide, así que el aviso le llega solo a quien quisiste mencionar.',
      pt: 'Quando o nome de alguém do time é o começo do de outra pessoa (Ana e Ana López), mencionar o mais longo numa nota do candidato avisava as duas. Agora cada @ vai para o nome mais longo que coincide, então só a pessoa que você quis mencionar recebe o aviso.',
    },
  ],
} satisfies ChangelogEntry;
