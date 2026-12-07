import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-0014-retro-mono-legible',
  date: '2026-12-07',
  title: {
    en: 'Retro look: shortcuts and issue IDs are easier to read',
    es: 'Aspecto Retro: atajos e identificadores de issues más fáciles de leer',
    pt: 'Visual Retro: atalhos e identificadores de issues mais fáceis de ler',
  },
  items: [
    {
      product: 'groups',
      en: 'In the Retro look, the keyboard shortcuts next to "Pick a chat" are bold and no longer faded, so they read on the teal background, in light and dark.',
      es: 'En el aspecto Retro, los atajos de teclado junto a "Elegí un chat" van en negrita y ya no se ven desvaídos: se leen sobre el fondo verde azulado, en claro y en oscuro.',
      pt: 'No visual Retro, os atalhos de teclado ao lado de "Escolha uma conversa" ficam em negrito e não aparecem mais apagados: dá para ler sobre o fundo verde-azulado, no claro e no escuro.',
    },
    {
      product: 'inbox',
      en: 'The same for the shortcut list in Inbox help.',
      es: 'Lo mismo en la lista de atajos de la ayuda de Inbox.',
      pt: 'O mesmo na lista de atalhos da ajuda do Inbox.',
    },
    {
      product: 'track',
      en: 'Issue IDs like ENG-4 are bold in the Retro look: the thin monospace was hard to read on the gray.',
      es: 'Los identificadores de issues como ENG-4 van en negrita en el aspecto Retro: el monoespaciado fino costaba leerse sobre el gris.',
      pt: 'Os identificadores de issues como ENG-4 ficam em negrito no visual Retro: a fonte monoespaçada fina era difícil de ler sobre o cinza.',
    },
  ],
} satisfies ChangelogEntry;
