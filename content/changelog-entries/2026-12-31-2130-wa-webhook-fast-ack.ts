import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-2130-wa-webhook-fast-ack',
  date: '2026-12-31',
  title: {
    en: 'A slow moment in the database no longer snowballs',
    es: 'Un momento lento de la base ya no se vuelve una avalancha',
    pt: 'Um momento lento do banco não vira mais uma avalanche',
  },
  items: [
    {
      product: 'inbox',
      en: 'When saving a WhatsApp update takes long, we answer WhatsApp right away and keep saving in the background. Before, the slow update was cut off and sent again up to ten times, which slowed down the whole app.',
      es: 'Cuando guardar un aviso de WhatsApp tarda, le contestamos a WhatsApp enseguida y seguimos guardando en segundo plano. Antes el aviso lento se cortaba y llegaba de nuevo hasta diez veces, y eso trababa toda la app.',
      pt: 'Quando salvar um aviso do WhatsApp demora, respondemos ao WhatsApp na hora e continuamos salvando em segundo plano. Antes o aviso lento era cortado e chegava de novo até dez vezes, o que travava o app inteiro.',
    },
    {
      product: 'groups',
      en: 'The same for the numbers in Lines.',
      es: 'Lo mismo para los números de Lines.',
      pt: 'O mesmo para os números do Lines.',
    },
  ],
} satisfies ChangelogEntry;
