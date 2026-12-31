import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-1633-inbox-away-reply',
  date: '2026-12-16',
  title: {
    en: 'Inbox: automatic reply when you are away',
    es: 'Inbox: respuesta automática cuando no estás',
    pt: 'Inbox: resposta automática quando você está fora',
  },
  items: [
    {
      product: 'inbox',
      en: 'Like the vacation responder in Gmail and Outlook: turn on "Automatic reply when you are away" for an email account in Inbox settings, write your message and, if you want, the first and last day. Each person who emails you gets one reply in the thread, and another only if they write again 4 days later. Newsletters, automated emails, no-reply addresses, blocked senders and spam get nothing. The email stays in To reply, the reply is marked as automatic in the thread, and a notice above the list reminds you it is on, with Turn off.',
      es: 'Como la respuesta de vacaciones de Gmail y Outlook: prendé "Respuesta automática cuando no estás" en una cuenta de correo en los ajustes de Inbox, escribí tu mensaje y, si querés, el primer y el último día. Cada persona que te escribe recibe una respuesta en el hilo, y otra solo si vuelve a escribir 4 días después. Boletines, correos automáticos, direcciones no-reply, remitentes bloqueados y spam no reciben nada. El correo sigue en Para responder, la respuesta queda marcada como automática en el hilo y un aviso arriba de la lista te recuerda que está prendida, con Apagar.',
      pt: 'Como a resposta de férias do Gmail e do Outlook: ligue "Resposta automática quando você está fora" numa conta de e-mail nas configurações do Inbox, escreva a sua mensagem e, se quiser, o primeiro e o último dia. Cada pessoa que escreve para você recebe uma resposta na conversa, e outra só se escrever de novo 4 dias depois. Newsletters, e-mails automáticos, endereços no-reply, remetentes bloqueados e spam não recebem nada. O e-mail continua em Para responder, a resposta fica marcada como automática na conversa e um aviso acima da lista lembra que ela está ligada, com Desligar.',
    },
  ],
} satisfies ChangelogEntry;
