import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-inbox-open-notice',
  date: '2026-12-08',
  title: {
    en: 'Inbox: a notice when someone opens your email',
    es: 'Inbox: un aviso cuando alguien abre tu correo',
    pt: 'Inbox: um aviso quando alguém abre o seu e-mail',
  },
  items: [
    {
      product: 'inbox',
      en: 'With read receipts on (Settings › Accounts), the first time an email you sent is opened you get a notice in the bell, with the recipient, the subject and a link to the thread. Later opens only show in the thread, so a reread does not notify you again.',
      es: 'Con la confirmación de lectura prendida (Ajustes › Cuentas), la primera vez que se abre un correo que mandaste te llega un aviso en la campana, con quién lo recibió, el asunto y el link al hilo. Las aperturas siguientes solo se ven en el hilo, así una relectura no te vuelve a avisar.',
      pt: 'Com a confirmação de leitura ligada (Configurações › Contas), na primeira vez que um e-mail que você enviou é aberto chega um aviso no sino, com quem recebeu, o assunto e o link para a conversa. As aberturas seguintes só aparecem na conversa, então uma releitura não avisa de novo.',
    },
  ],
} satisfies ChangelogEntry;
