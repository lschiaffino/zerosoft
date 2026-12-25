import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-0850-track-recent-issues',
  date: '2026-12-25',
  title: {
    en: 'Track: the issues you viewed recently, in Search',
    es: 'Track: los issues que viste hace poco, en Search',
    pt: 'Track: os issues que você viu recentemente, no Search',
  },
  items: [
    {
      product: 'track',
      en: 'Track › Search now opens with "Recently viewed": the last 12 issues you opened in this browser, the latest first. Click one, or press the down arrow and Enter, to go back to it. The list is kept in your browser and "Clear" empties it.',
      es: 'Track › Search ahora abre con "Vistos hace poco": los últimos 12 issues que abriste en este navegador, el último primero. Hacé clic en uno, o apretá flecha abajo y Enter, para volver. La lista se guarda en tu navegador y "Borrar" la vacía.',
      pt: 'O Track › Search agora abre com "Vistos recentemente": os últimos 12 issues que você abriu neste navegador, o último primeiro. Clique em um, ou aperte seta para baixo e Enter, para voltar. A lista fica no seu navegador e "Limpar" a esvazia.',
    },
  ],
} satisfies ChangelogEntry;
