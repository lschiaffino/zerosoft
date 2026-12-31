import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-0930-track-view-export-csv',
  date: '2026-12-31',
  title: {
    en: 'Track: export any view as CSV from ⌘K',
    es: 'Track: exportá cualquier vista a CSV desde ⌘K',
    pt: 'Track: exporte qualquer visualização para CSV pelo ⌘K',
  },
  items: [
    {
      product: 'track',
      en: 'Press ⌘K (Ctrl K) on any issue list or board and pick "Export view as CSV". You get the issues the view shows, with its filters, including the ones not loaded yet on screen, in the same order you see them. Groups you reordered keep that order. The columns are the same as the workspace export, so the file opens in a spreadsheet or goes back in through the CSV import. Up to 2,000 issues per export. Before, the only export was the whole workspace or a whole team, from Settings.',
      es: 'Apretá ⌘K (Ctrl K) en cualquier lista o tablero de issues y elegí "Exportar la vista a CSV". Te bajás los issues que muestra la vista, con sus filtros, también los que todavía no se cargaron en pantalla, en el mismo orden en que los ves. Los grupos que reordenaste mantienen ese orden. Las columnas son las mismas del export del workspace, así que el archivo se abre en una planilla o vuelve a entrar por el import de CSV. Hasta 2.000 issues por export. Antes solo se podía exportar el workspace entero o un team entero, desde Ajustes.',
      pt: 'Pressione ⌘K (Ctrl K) em qualquer lista ou quadro de issues e escolha "Exportar a visualização para CSV". Você baixa os issues que a visualização mostra, com os filtros dela, inclusive os que ainda não carregaram na tela, na mesma ordem em que aparecem. Os grupos que você reordenou mantêm essa ordem. As colunas são as mesmas do export do workspace, então o arquivo abre numa planilha ou volta pelo import de CSV. Até 2.000 issues por export. Antes só dava para exportar o workspace inteiro ou um team inteiro, pelas Configurações.',
    },
  ],
} satisfies ChangelogEntry;
