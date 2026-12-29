import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-0300-track-filter-no-labels',
  date: '2026-12-29',
  title: {
    en: 'Track: filter issues that have no labels',
    es: 'Track: filtrá los issues que no tienen labels',
    pt: 'Track: filtre os issues que não têm labels',
  },
  items: [
    {
      product: 'track',
      en: 'The Labels filter now starts with No labels, as in Linear, next to No assignee, No cycle and No project. Pick it alone to find issues nobody labeled yet, or with other labels to see those issues plus the unlabeled ones. Saved views imported from Linear with "no labels or …" now find the unlabeled issues too.',
      es: 'El filtro de Labels ahora empieza con Sin labels, como en Linear, al lado de Sin asignar, Sin cycle y Sin proyecto. Elegilo solo para encontrar los issues que nadie etiquetó todavía, o junto a otras labels para ver esos issues y además los que no tienen. Las vistas importadas de Linear con "sin labels o …" ahora también encuentran los issues sin labels.',
      pt: 'O filtro de Labels agora começa com Sem labels, como no Linear, ao lado de Sem responsável, Sem cycle e Sem projeto. Escolha sozinho para achar os issues que ninguém etiquetou ainda, ou junto com outras labels para ver esses issues e também os sem labels. As visualizações importadas do Linear com "sem labels ou …" agora também acham os issues sem labels.',
    },
    {
      product: 'track',
      en: 'On the phone, the menu of a filter chip near the right edge no longer sticks out of the screen and makes the page scroll sideways: it moves back inside.',
      es: 'En el teléfono, el menú de un chip de filtro cerca del borde derecho ya no se sale de la pantalla ni hace que la página se corra de costado: se acomoda adentro.',
      pt: 'No celular, o menu de um chip de filtro perto da borda direita não sai mais da tela nem faz a página rolar para o lado: ele se ajusta para dentro.',
    },
  ],
} satisfies ChangelogEntry;
