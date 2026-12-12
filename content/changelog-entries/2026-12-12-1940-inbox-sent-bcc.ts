import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-1940-inbox-sent-bcc',
  date: '2026-12-12',
  title: {
    en: 'Inbox: see the Bcc of the emails you send',
    es: 'Inbox: ver la Cco de los correos que mandás',
    pt: 'Inbox: ver a Cco dos e-mails que você envia',
  },
  items: [
    {
      product: 'inbox',
      en: 'An email you send with Bcc now keeps it: your own thread shows who got the hidden copy next to To and Cc, like Gmail. Only you see it. The people who get the email and teammates in a shared thread never do. Works with Gmail and Outlook accounts.',
      es: 'Un correo que mandás con Cco ahora la guarda: tu propio hilo muestra quién recibió la copia oculta al lado de Para y Cc, como en Gmail. Solo la ves vos. Quienes reciben el correo y el equipo en un hilo compartido nunca la ven. Anda con cuentas de Gmail y de Outlook.',
      pt: 'Um e-mail que você envia com Cco agora a guarda: sua própria conversa mostra quem recebeu a cópia oculta ao lado de Para e Cc, como no Gmail. Só você a vê. Quem recebe o e-mail e a equipe numa conversa compartilhada nunca a veem. Funciona com contas do Gmail e do Outlook.',
    },
  ],
} satisfies ChangelogEntry;
