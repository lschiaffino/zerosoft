import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-0835-lines-drafts-survive-tab',
  date: '2027-01-01',
  title: {
    en: 'Lines keeps what you were writing when you close the tab',
    es: 'Lines guarda lo que estabas escribiendo aunque cierres la pestaña',
    pt: 'O Lines guarda o que você estava escrevendo mesmo se fechar a aba',
  },
  items: [
    {
      product: 'groups',
      en: 'A message you started in a chat and did not send used to be lost when you closed the tab or the browser. Now it stays on this computer, like on WhatsApp Web: it is back in the chat, in Drafts and in the chat list, also in other tabs. Signing out deletes it.',
      es: 'Un mensaje que empezaste en un chat y no mandaste se perdía al cerrar la pestaña o el navegador. Ahora queda en esta compu, como en WhatsApp Web: vuelve al chat, a Borradores y a la lista de chats, también en otras pestañas. Al cerrar sesión se borra.',
      pt: 'Uma mensagem que você começou em uma conversa e não enviou se perdia ao fechar a aba ou o navegador. Agora ela fica neste computador, como no WhatsApp Web: volta para a conversa, para Rascunhos e para a lista de conversas, também em outras abas. Sair da conta a apaga.',
    },
  ],
} satisfies ChangelogEntry;
