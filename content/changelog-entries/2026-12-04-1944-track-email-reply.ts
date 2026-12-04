import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-1944-track-email-reply',
  date: '2026-12-04',
  title: {
    en: 'Track: reply by email to whoever sent a request',
    es: 'Track: respondé por email a quien mandó un pedido',
    pt: 'Track: responda por email a quem enviou um pedido',
  },
  items: [
    {
      product: 'track',
      en: 'An issue that came in through a team\'s email intake now shows who sent it. Workspace members who can see the issue can answer with Reply by email: the sender gets only what you write, in the same email thread, and your reply stays on the issue as a comment. When they answer, their reply and its attachments are added to the issue as a comment, as long as it comes from the same address. Issues created by email before this change can\'t be replied to from Track.',
      es: 'Un issue que entró por la entrada de email de un team ahora muestra quién lo mandó. Las personas del workspace que ven el issue pueden contestar con Responder por email: al remitente le llega solo lo que escribís, en el mismo hilo de email, y tu respuesta queda en el issue como comentario. Cuando contesta, su respuesta y sus adjuntos se suman al issue como comentario, siempre que venga de la misma dirección. A los issues que entraron por email antes de este cambio no se les puede contestar desde Track.',
      pt: 'Um issue que entrou pela entrada de email de um team agora mostra quem o enviou. As pessoas do workspace que veem o issue podem responder com Responder por email: o remetente recebe só o que você escreve, na mesma thread de email, e sua resposta fica no issue como comentário. Quando ele responde, a resposta e os anexos entram no issue como comentário, desde que venham do mesmo endereço. Issues que entraram por email antes desta mudança não podem ser respondidos pelo Track.',
    },
  ],
} satisfies ChangelogEntry;
