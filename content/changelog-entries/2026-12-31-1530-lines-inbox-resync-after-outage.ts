import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-1530-lines-inbox-resync-after-outage',
  date: '2026-12-31',
  title: {
    en: 'Lines and Inbox: messages that arrive during an outage come back on their own',
    es: 'Lines e Inbox: los mensajes que llegan durante una caída vuelven solos',
    pt: 'Lines e Inbox: as mensagens que chegam durante uma queda voltam sozinhas',
  },
  items: [
    {
      product: 'groups',
      en: 'If zerosoft is down for a few minutes, the WhatsApp messages that arrived in the meantime stay on the WhatsApp server. When it comes back, each connected line brings them in again from the newest chats and stops at what it already had. Nothing is duplicated.',
      es: 'Si zerosoft se cae unos minutos, los mensajes de WhatsApp que llegaron mientras tanto quedan en el servidor de WhatsApp. Cuando vuelve, cada línea conectada los vuelve a traer desde los chats más nuevos y frena al llegar a lo que ya tenía. No se duplica nada.',
      pt: 'Se o zerosoft cair por alguns minutos, as mensagens do WhatsApp que chegaram nesse meio-tempo ficam no servidor do WhatsApp. Quando ele volta, cada linha conectada as traz de novo a partir das conversas mais recentes e para ao chegar no que já tinha. Nada é duplicado.',
    },
    {
      product: 'inbox',
      en: 'After an outage, your WhatsApp brings in again the chats that had activity during it, in the background and without the import notice. Nothing is duplicated, and if you start a full import it replaces this one.',
      es: 'Después de una caída, tu WhatsApp vuelve a traer los chats que tuvieron movimiento durante la caída, en segundo plano y sin el aviso de importación. No se duplica nada, y si arrancás una importación completa, reemplaza a esta.',
      pt: 'Depois de uma queda, o seu WhatsApp traz de novo as conversas que tiveram movimento durante ela, em segundo plano e sem o aviso de importação. Nada é duplicado, e se você iniciar uma importação completa, ela substitui esta.',
    },
  ],
} satisfies ChangelogEntry;
