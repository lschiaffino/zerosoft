import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-2245-lines-inbox-mobile-edge',
  date: '2026-12-21',
  title: {
    en: 'Lines and Inbox: no stray line on the right edge of the phone',
    es: 'Lines e Inbox: sin la raya en el borde derecho del teléfono',
    pt: 'Lines e Inbox: sem a linha na borda direita do celular',
  },
  items: [
    {
      product: 'groups',
      en: 'On a phone or a narrow window, the chat list and the open chat showed a thin gray line down the right edge of the screen, left over from the border between panels on a computer. It is gone in every look.',
      es: 'En el teléfono o en una ventana angosta, la lista de chats y el chat abierto mostraban una raya gris fina en el borde derecho de la pantalla, que sobraba del borde entre paneles de la computadora. Ya no está, en todos los aspectos.',
      pt: 'No celular ou numa janela estreita, a lista de conversas e a conversa aberta mostravam uma linha cinza fina na borda direita da tela, que sobrava da borda entre painéis do computador. Ela sumiu, em todos os visuais.',
    },
    {
      product: 'inbox',
      en: 'The same fix in the Inbox chat list.',
      es: 'El mismo arreglo en la lista de chats de Inbox.',
      pt: 'A mesma correção na lista de conversas do Inbox.',
    },
  ],
} satisfies ChangelogEntry;
