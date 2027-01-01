import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-2250-crew-touch-range-notes',
  date: '2026-12-31',
  title: {
    en: 'Crew: pick the lines of a diff note with your finger',
    es: 'Crew: elegí las líneas de una nota del diff con el dedo',
    pt: 'Crew: escolha as linhas de uma nota do diff com o dedo',
  },
  items: [
    {
      product: 'crew',
      en: 'On a phone or tablet, hold your finger on the + next to a line of the diff for a moment, then slide it up or down to pick several lines for one note. The page stays still while you pick, and the note opens when you lift your finger. Swiping right away still scrolls, and a quick tap still adds a note to one line.',
      es: 'En un teléfono o una tablet, dejá el dedo un momento sobre el + de una línea del diff y deslizalo para arriba o para abajo para elegir varias líneas para una nota. La página no se mueve mientras elegís, y la nota se abre cuando levantás el dedo. Deslizar enseguida sigue haciendo scroll, y un toque corto sigue dejando una nota en una sola línea.',
      pt: 'Em um celular ou tablet, segure o dedo por um momento sobre o + de uma linha do diff e deslize para cima ou para baixo para escolher várias linhas para uma nota. A página fica parada enquanto você escolhe, e a nota abre quando você levanta o dedo. Deslizar logo de cara continua rolando a página, e um toque rápido continua deixando uma nota em uma linha só.',
    },
  ],
} satisfies ChangelogEntry;
