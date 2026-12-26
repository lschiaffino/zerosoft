import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-2010-wa-menu-scroll-cue',
  date: '2026-12-25',
  title: {
    en: 'Lines and Inbox: a long menu shows that it keeps going',
    es: 'Lines e Inbox: un menú largo muestra que sigue',
    pt: 'Lines e Inbox: um menu longo mostra que continua',
  },
  items: [
    {
      product: 'groups',
      en: 'When a chat menu is taller than the screen, as the chat ⋯ can be on a phone, it now ends halfway through an option and fades at the edge, so it is clear you can scroll to see the rest. Before, the last options sat just below the edge with nothing to show they were there.',
      es: 'Cuando un menú del chat es más alto que la pantalla, como puede pasar con el ⋯ del chat en el teléfono, ahora termina a mitad de una opción y se esfuma en el borde, así se ve que se puede correr para ver el resto. Antes las últimas opciones quedaban justo bajo el borde, sin nada que dijera que estaban ahí.',
      pt: 'Quando um menu da conversa é mais alto que a tela, como pode acontecer com o ⋯ da conversa no celular, agora ele termina no meio de uma opção e esmaece na borda, então dá para ver que é possível rolar para ver o resto. Antes as últimas opções ficavam logo abaixo da borda, sem nada que indicasse que estavam ali.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats on a phone, the chat ⋯ menu shows that it scrolls: it ends halfway through an option and fades at the bottom, so the last options are easy to find.',
      es: 'En los chats de WhatsApp en el teléfono, el menú ⋯ del chat muestra que se corre: termina a mitad de una opción y se esfuma abajo, así las últimas opciones se encuentran fácil.',
      pt: 'Nas conversas do WhatsApp no celular, o menu ⋯ da conversa mostra que rola: termina no meio de uma opção e esmaece embaixo, então as últimas opções são fáceis de achar.',
    },
  ],
} satisfies ChangelogEntry;
