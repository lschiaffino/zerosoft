import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-1215-board-list-sort',
  date: '2027-01-02',
  title: {
    en: 'Board: sort your boards',
    es: 'Board: ordená tus pizarras',
    pt: 'Board: ordene seus quadros',
  },
  items: [
    {
      product: 'board',
      en: 'The board list has a new "Sort by" menu: recently updated, recently created or name from A to Z. Starred boards stay on top, it works inside folders, and the browser remembers your choice.',
      es: 'La lista de pizarras tiene un menú nuevo, "Ordenar por": modificadas hace poco, creadas hace poco o nombre de A a Z. Las destacadas siguen arriba, funciona dentro de las carpetas y el navegador recuerda tu elección.',
      pt: 'A lista de quadros tem um menu novo, "Ordenar por": modificados recentemente, criados recentemente ou nome de A a Z. Os favoritos continuam no topo, funciona dentro das pastas e o navegador lembra a sua escolha.',
    },
  ],
} satisfies ChangelogEntry;
