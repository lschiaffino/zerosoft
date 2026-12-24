import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-1640-track-phone-search',
  date: '2026-12-23',
  title: {
    en: 'Track: wider issue search on the phone',
    es: 'Track: búsqueda de issues más ancha en el teléfono',
    pt: 'Track: busca de issues mais larga no celular',
  },
  items: [
    {
      product: 'track',
      en: 'On a phone the issue search shared its line with Saved views and Display and was so narrow that its hint read "Se…". It now takes the whole line, with the two buttons below it.',
      es: 'En el teléfono la búsqueda de issues compartía la línea con Vistas guardadas y Mostrar y quedaba tan angosta que su texto de ayuda decía "Bu…". Ahora ocupa la línea entera, con los dos botones debajo.',
      pt: 'No celular a busca de issues dividia a linha com Visualizações salvas e Exibir e ficava tão estreita que o texto de ajuda dizia "Bu…". Agora ocupa a linha inteira, com os dois botões embaixo.',
    },
  ],
} satisfies ChangelogEntry;
