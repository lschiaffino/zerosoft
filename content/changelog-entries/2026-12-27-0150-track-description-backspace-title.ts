import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-0150-track-description-backspace-title',
  date: '2026-12-27',
  title: {
    en: 'Track: Backspace in an empty description goes back to the title',
    es: 'Track: Backspace en una descripción vacía vuelve al título',
    pt: 'Track: Backspace numa descrição vazia volta ao título',
  },
  items: [
    {
      product: 'track',
      en: 'On the issue page, pressing Backspace in an empty description puts the cursor at the end of the title, so you can fix the title without reaching for the mouse. With text in the description, Backspace deletes as usual.',
      es: 'En la página del issue, Backspace en una descripción vacía pone el cursor al final del título, así corregís el título sin ir al mouse. Con texto en la descripción, Backspace borra como siempre.',
      pt: 'Na página do issue, Backspace numa descrição vazia coloca o cursor no fim do título, assim você corrige o título sem usar o mouse. Com texto na descrição, Backspace apaga como sempre.',
    },
  ],
} satisfies ChangelogEntry;
