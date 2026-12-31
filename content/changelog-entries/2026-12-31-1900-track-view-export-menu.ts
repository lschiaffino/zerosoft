import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-1900-track-view-export-menu',
  date: '2026-12-31',
  title: {
    en: 'Track: export the view as CSV from the Saved views menu',
    es: 'Track: exportá la vista a CSV desde el menú de vistas guardadas',
    pt: 'Track: exporte a visualização para CSV pelo menu de visualizações salvas',
  },
  items: [
    {
      product: 'track',
      en: 'The Saved views menu on every issue list and board now ends with "Export view as CSV". It downloads what you are looking at, with the filters, grouping and order on screen, even if you have not saved the view or have no saved views yet. It is the same export as ⌘K, which only showed it when you typed "export" outside a saved view.',
      es: 'El menú de vistas guardadas de cada lista y tablero de issues ahora termina con "Exportar la vista a CSV". Baja lo que estás viendo, con los filtros, el agrupado y el orden de la pantalla, aunque no hayas guardado la vista o todavía no tengas ninguna. Es el mismo export que ⌘K, donde fuera de una vista guardada solo aparecía si escribías "export".',
      pt: 'O menu de visualizações salvas de cada lista e quadro de issues agora termina com "Exportar a visualização para CSV". Ele baixa o que você está vendo, com os filtros, o agrupamento e a ordem da tela, mesmo que você não tenha salvado a visualização ou ainda não tenha nenhuma. É o mesmo export do ⌘K, onde fora de uma visualização salva ele só aparecia se você digitasse "export".',
    },
  ],
} satisfies ChangelogEntry;
