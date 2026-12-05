import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-notes-save-on-leave',
  date: '2026-12-05',
  title: {
    en: 'Notes: what you type right before closing the tab is saved',
    es: 'Notes: lo que escribís justo antes de cerrar la pestaña se guarda',
    pt: 'Notes: o que você digita logo antes de fechar a aba é salvo',
  },
  items: [
    {
      product: 'notes',
      en: 'Notes saves a moment after you stop typing. If you closed the tab or went to another site in that moment, the last words were lost. Now that last save goes out as the page closes and reaches the server.',
      es: 'Notes guarda un instante después de que dejás de escribir. Si cerrabas la pestaña o ibas a otro sitio en ese instante, las últimas palabras se perdían. Ahora ese último guardado sale al cerrarse la página y llega al servidor.',
      pt: 'O Notes salva um instante depois que você para de digitar. Se você fechava a aba ou ia para outro site nesse instante, as últimas palavras se perdiam. Agora esse último salvamento sai quando a página fecha e chega ao servidor.',
    },
  ],
} satisfies ChangelogEntry;
