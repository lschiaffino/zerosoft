import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-0104-ctx-menu-scroll-before-open',
  date: '2026-12-05',
  title: {
    en: 'Lines and Inbox: the right-click menu of a chat stays open right after scrolling',
    es: 'Lines e Inbox: el menú del clic derecho de un chat queda abierto justo después de correr la lista',
    pt: 'Lines e Inbox: o menu do clique direito de um chat fica aberto logo depois de rolar a lista',
  },
  items: [
    {
      product: 'groups',
      en: 'Right-clicking a chat while the list was still moving (the end of a trackpad scroll, or a row the list had just brought into view) opened the menu and closed it at once. Scrolling closes it only after it opens.',
      es: 'Hacer clic derecho en un chat mientras la lista todavía se movía (el final de un scroll con el trackpad, o una fila que la lista acababa de traer a la vista) abría el menú y lo cerraba enseguida. Correr la lista lo cierra solo después de que se abre.',
      pt: 'Clicar com o botão direito num chat enquanto a lista ainda se movia (o fim de uma rolagem no trackpad, ou uma linha que a lista acabava de trazer para a vista) abria o menu e o fechava na hora. Rolar a lista o fecha só depois que ele abre.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox.',
      es: 'Lo mismo en Inbox.',
      pt: 'O mesmo no Inbox.',
    },
  ],
} satisfies ChangelogEntry;
