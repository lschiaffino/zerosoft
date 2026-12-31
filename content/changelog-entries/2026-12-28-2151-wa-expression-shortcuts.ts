import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-2151-wa-expression-shortcuts',
  date: '2026-12-28',
  title: {
    en: 'Lines and Inbox: Ctrl+Alt+E, G and S open emoji, GIFs and stickers',
    es: 'Lines e Inbox: Ctrl+Alt+E, G y S abren emojis, GIF y stickers',
    pt: 'Lines e Inbox: Ctrl+Alt+E, G e S abrem emojis, GIFs e figurinhas',
  },
  items: [
    {
      product: 'groups',
      en: 'The WhatsApp Web shortcuts for the panel next to the message field: Ctrl+Alt+E opens Emoji, Ctrl+Alt+G opens GIFs and Ctrl+Alt+S opens Stickers (Cmd+Ctrl on a Mac). They work while you type; the same shortcut again closes the panel. In an internal note only Emoji opens, since notes have no GIFs or stickers. They are in the shortcut list too.',
      es: 'Los atajos de WhatsApp Web del panel al lado del campo del mensaje: Ctrl+Alt+E abre Emoji, Ctrl+Alt+G abre GIF y Ctrl+Alt+S abre Stickers (Cmd+Ctrl en Mac). Andan mientras escribís; el mismo atajo otra vez cierra el panel. En una nota interna solo abre Emoji, porque las notas no llevan GIF ni stickers. También están en la lista de atajos.',
      pt: 'Os atalhos do WhatsApp Web do painel ao lado do campo da mensagem: Ctrl+Alt+E abre Emoji, Ctrl+Alt+G abre GIFs e Ctrl+Alt+S abre Figurinhas (Cmd+Ctrl no Mac). Funcionam enquanto você digita; o mesmo atalho de novo fecha o painel. Numa nota interna só abre Emoji, porque notas não têm GIFs nem figurinhas. Também estão na lista de atalhos.',
    },
    {
      product: 'inbox',
      en: 'In a WhatsApp chat, Ctrl+Alt+E, G and S open the Emoji, GIFs and Stickers panel of the message field, like WhatsApp Web and Lines. While you edit a message only Emoji opens.',
      es: 'En un chat de WhatsApp, Ctrl+Alt+E, G y S abren el panel de Emoji, GIF y Stickers del campo del mensaje, como WhatsApp Web y Lines. Mientras editás un mensaje solo abre Emoji.',
      pt: 'Numa conversa do WhatsApp, Ctrl+Alt+E, G e S abrem o painel de Emoji, GIFs e Figurinhas do campo da mensagem, como o WhatsApp Web e o Lines. Enquanto você edita uma mensagem só abre Emoji.',
    },
  ],
} satisfies ChangelogEntry;
