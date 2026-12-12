import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-0823-lines-inbox-pin-whatsapp',
  date: '2026-12-12',
  title: {
    en: 'Lines and Inbox: pins go to WhatsApp and come back from the phone',
    es: 'Lines e Inbox: los fijados llegan a WhatsApp y vuelven desde el teléfono',
    pt: 'Lines e Inbox: as mensagens fixadas chegam ao WhatsApp e voltam do celular',
  },
  items: [
    {
      product: 'groups',
      en: 'Pin a message on a line connected by QR and it is pinned in the WhatsApp chat too, for 30 days, like pinning from the phone. A pin made on the phone, or by someone else in the chat, shows in the pinned strip at the top of the open chat; with three pinned, the new one replaces the oldest, as on WhatsApp. It needs our WhatsApp server updated; until then the message stays pinned only in Lines, as before. Not tried with a real phone yet.',
      es: 'Fijá un mensaje en una línea conectada por QR y queda fijado también en el chat de WhatsApp, por 30 días, como al fijar desde el teléfono. Lo que se fija desde el teléfono, o lo fija otra persona del chat, aparece en la franja de fijados arriba del chat abierto; con tres fijados, el nuevo reemplaza al más viejo, como en WhatsApp. Necesita nuestro servidor de WhatsApp actualizado; hasta entonces el mensaje queda fijado solo en Lines, como antes. Todavía no está probado con un teléfono real.',
      pt: 'Fixe uma mensagem numa linha conectada por QR e ela fica fixada também na conversa do WhatsApp, por 30 dias, como ao fixar pelo celular. O que se fixa pelo celular, ou outra pessoa da conversa fixa, aparece na faixa de fixadas no topo da conversa aberta; com três fixadas, a nova substitui a mais antiga, como no WhatsApp. Precisa do nosso servidor de WhatsApp atualizado; até lá a mensagem fica fixada só no Lines, como antes. Ainda não foi testado com um celular real.',
    },
    {
      product: 'inbox',
      en: 'The same in the WhatsApp chats of Inbox: Pin reaches WhatsApp, and pins made on the phone show in the strip at the top of the chat.',
      es: 'Lo mismo en los chats de WhatsApp de Inbox: Fijar llega a WhatsApp, y lo que se fija desde el teléfono aparece en la franja de arriba del chat.',
      pt: 'O mesmo nas conversas do WhatsApp do Inbox: Fixar chega ao WhatsApp, e o que se fixa pelo celular aparece na faixa no topo da conversa.',
    },
  ],
} satisfies ChangelogEntry;
