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
      en: 'An issue that came in through a team\'s email intake now shows who sent it. Workspace members who can see the issue can answer with Reply by email: the sender gets only what you write, in the same email thread, and your reply stays on the issue as a comment. When they answer, their reply is added to the issue as a comment and its attachments to the issue\'s attachments, as long as it comes from the same address. If the email that created the issue didn\'t pass the sender check, the issue shows the sender as unverified. Issues created by email before this change can\'t be replied to from Track.',
      es: 'Un issue que entró por la entrada de email de un team ahora muestra quién lo mandó. Las personas del workspace que ven el issue pueden contestar con Responder por email: al remitente le llega solo lo que escribís, en el mismo hilo de email, y tu respuesta queda en el issue como comentario. Cuando contesta, su respuesta se suma al issue como comentario y sus adjuntos a los adjuntos del issue, siempre que venga de la misma dirección. Si el email que creó el issue no pasó el control del remitente, el issue muestra al remitente como sin verificar. A los issues que entraron por email antes de este cambio no se les puede contestar desde Track.',
      pt: 'Um issue que entrou pela entrada de email de um team agora mostra quem o enviou. As pessoas do workspace que veem o issue podem responder com Responder por email: o remetente recebe só o que você escreve, na mesma thread de email, e sua resposta fica no issue como comentário. Quando ele responde, a resposta entra no issue como comentário e os anexos nos anexos do issue, desde que venham do mesmo endereço. Se o email que criou o issue não passou na verificação do remetente, o issue mostra o remetente como não verificado. Issues que entraram por email antes desta mudança não podem ser respondidos pelo Track.',
    },
  ],
} satisfies ChangelogEntry;
