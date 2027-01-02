import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-docs-page-menu-fit',
  date: '2027-01-02',
  title: {
    en: 'Docs: the page menu fits short windows',
    es: 'Docs: el menú de la página entra en ventanas bajas',
    pt: 'Docs: o menu da página cabe em janelas baixas',
  },
  items: [
    {
      product: 'docs',
      en: 'In a short window or on a phone, the ••• menu of a page ran past the bottom of the screen, so Move to trash and the last options couldn’t be reached. The menu now stops at the bottom edge and scrolls inside.',
      es: 'En una ventana baja o en el teléfono, el menú ••• de una página se salía por abajo de la pantalla y no se llegaba a Mover a la papelera ni a las últimas opciones. Ahora el menú llega hasta el borde de abajo y se desplaza adentro.',
      pt: 'Numa janela baixa ou no celular, o menu ••• de uma página passava da borda de baixo da tela e não dava para chegar em Mover para a lixeira nem nas últimas opções. Agora o menu vai até a borda de baixo e rola por dentro.',
    },
  ],
} satisfies ChangelogEntry;
