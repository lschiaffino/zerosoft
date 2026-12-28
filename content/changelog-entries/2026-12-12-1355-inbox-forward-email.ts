import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-1355-inbox-forward-email',
  date: '2026-12-12',
  title: {
    en: 'Inbox: forward an email with its attachments',
    es: 'Inbox: reenviar un correo con sus adjuntos',
    pt: 'Inbox: encaminhar um e-mail com os anexos',
  },
  items: [
    {
      product: 'inbox',
      en: 'Each email in a thread has a forward arrow. It opens Forward with To, Cc and Bcc, a note on top and the subject as Fwd:, which you can change. The attachments of the original go along unless you switch them off, and you can add files of your own. The email goes out from the account of the thread, with who sent the original, when, its subject and recipients on top of its text, and opens as a new thread. Works with Gmail and Outlook accounts.',
      es: 'Cada correo de un hilo tiene una flecha para reenviarlo. Abre Reenviar con Para, Cc y Cco, una nota arriba y el asunto como Fwd:, que se puede cambiar. Los adjuntos del original van incluidos salvo que los apagues, y podés sumar archivos propios. El correo sale desde la cuenta del hilo, con quién mandó el original, cuándo, su asunto y sus destinatarios arriba de su texto, y se abre como un hilo nuevo. Anda con cuentas de Gmail y de Outlook.',
      pt: 'Cada e-mail de uma conversa tem uma seta para encaminhar. Ela abre Encaminhar com Para, Cc e Cco, uma nota em cima e o assunto como Fwd:, que dá para mudar. Os anexos do original vão junto a menos que você os desligue, e dá para somar arquivos seus. O e-mail sai da conta da conversa, com quem enviou o original, quando, o assunto e os destinatários em cima do texto dele, e abre como uma conversa nova. Funciona com contas do Gmail e do Outlook.',
    },
  ],
} satisfies ChangelogEntry;
