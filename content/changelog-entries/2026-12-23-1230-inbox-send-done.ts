import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-1230-inbox-send-done',
  date: '2026-12-23',
  title: {
    en: 'Inbox: send an email and mark it done in one step',
    es: 'Inbox: enviar un correo y marcarlo como hecho en un solo paso',
    pt: 'Inbox: enviar um e-mail e marcá-lo como feito em um só passo',
  },
  items: [
    {
      product: 'inbox',
      en: 'In an email reply, ⌘⌥Enter (Ctrl+Alt+Enter) sends it and moves the thread to Done, with an Undo notice. ⌘Enter keeps sending only.',
      es: 'En la respuesta a un correo, ⌘⌥Enter (Ctrl+Alt+Enter) lo envía y pasa el hilo a Hecho, con aviso para Deshacer. ⌘Enter sigue solo enviando.',
      pt: 'Na resposta a um e-mail, ⌘⌥Enter (Ctrl+Alt+Enter) envia e move a conversa para Feito, com aviso para Desfazer. ⌘Enter continua só enviando.',
    },
  ],
} satisfies ChangelogEntry;
