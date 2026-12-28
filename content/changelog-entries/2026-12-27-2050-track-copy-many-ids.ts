import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-2050-track-copy-many-ids',
  date: '2026-12-27',
  title: {
    en: 'Track: copy the IDs or links of several issues at once',
    es: 'Track: copiá los ID o los links de varios issues a la vez',
    pt: 'Track: copie os IDs ou os links de vários issues de uma vez',
  },
  items: [
    {
      product: 'track',
      en: 'With several issues selected, ⌘. used to do nothing. Now it copies their IDs in list order, separated by commas (ENG-2, ENG-10), ready for a standup note or a pull request. ⌘⇧, copies one link per line. The right-click menu of a selected row does the same, and both are in ⌘K as "Copy 3 issue IDs" and "Copy 3 issue URLs".',
      es: 'Con varios issues seleccionados, ⌘. no hacía nada. Ahora copia sus ID en el orden de la lista, separados por comas (ENG-2, ENG-10), listos para pegar en un standup o en un pull request. ⌘⇧, copia un link por línea. El menú del clic derecho sobre una fila seleccionada hace lo mismo, y los dos están en ⌘K como "Copiar los ID de 3 issues" y "Copiar las URL de 3 issues".',
      pt: 'Com vários issues selecionados, ⌘. não fazia nada. Agora ele copia os IDs na ordem da lista, separados por vírgulas (ENG-2, ENG-10), prontos para colar num standup ou num pull request. ⌘⇧, copia um link por linha. O menu do clique direito numa linha selecionada faz o mesmo, e os dois estão no ⌘K como "Copiar os IDs de 3 issues" e "Copiar as URLs de 3 issues".',
    },
  ],
} satisfies ChangelogEntry;
