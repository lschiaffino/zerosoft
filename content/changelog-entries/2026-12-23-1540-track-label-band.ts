import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-1540-track-label-band',
  date: '2026-12-23',
  title: {
    en: 'Track: the top bar names the label page',
    es: 'Track: la barra de arriba nombra la página del label',
    pt: 'Track: a barra de cima nomeia a página do label',
  },
  items: [
    {
      product: 'track',
      en: 'On the page of a label the top bar said Overview. It now says Labels, and on an issue it says Issues until it shows the name of the team.',
      es: 'En la página de un label la barra de arriba decía Resumen. Ahora dice Etiquetas, y en un issue dice Issues hasta mostrar el nombre del team.',
      pt: 'Na página de um label a barra de cima dizia Visão geral. Agora diz Etiquetas, e em um issue diz Issues até mostrar o nome do time.',
    },
  ],
} satisfies ChangelogEntry;
