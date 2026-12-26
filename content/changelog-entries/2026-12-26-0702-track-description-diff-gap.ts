import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-0702-track-description-diff-gap',
  date: '2026-12-26',
  title: {
    en: 'Track: clearer changes in the description history',
    es: 'Track: cambios más claros en el historial de la descripción',
    pt: 'Track: mudanças mais claras no histórico da descrição',
  },
  items: [
    {
      product: 'track',
      en: 'In Description history, with Show changes on, a removed word and the word that replaced it no longer run together: there is a small gap between the two.',
      es: 'En el historial de la descripción, con Mostrar cambios prendido, una palabra quitada y la que la reemplazó ya no se leen pegadas: hay un pequeño espacio entre las dos.',
      pt: 'No histórico da descrição, com Mostrar mudanças ligado, uma palavra removida e a que a substituiu não aparecem mais coladas: há um pequeno espaço entre as duas.',
    },
  ],
} satisfies ChangelogEntry;
