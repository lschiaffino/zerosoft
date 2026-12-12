import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-1344-inbox-reply-all',
  date: '2026-12-12',
  title: {
    en: 'Inbox: reply all, Cc and Bcc',
    es: 'Inbox: responder a todos, Cc y Cco',
    pt: 'Inbox: responder a todos, Cc e Cco',
  },
  items: [
    {
      product: 'inbox',
      en: 'Replying to an email now goes to everyone on the last email, like Superhuman: the sender, the other people in To and the people in Cc, without your own address. Before, a reply only went to the sender and the people in copy were left out. The reply field shows who it goes to, and the Reply all button switches to replying only to the sender for that email. New message has Cc and Bcc. Works with Gmail and Outlook accounts.',
      es: 'Responder un correo ahora le llega a todos los del último correo, como en Superhuman: quien lo mandó, el resto de Para y los de Cc, sin tu propia dirección. Antes una respuesta iba solo a quien escribió y los que estaban en copia quedaban afuera. El campo de respuesta muestra a quién va, y el botón Responder a todos pasa a responder solo a quien escribió en ese correo. Mensaje nuevo tiene Cc y Cco. Anda con cuentas de Gmail y de Outlook.',
      pt: 'Responder um e-mail agora vai para todos do último e-mail, como no Superhuman: quem enviou, o resto de Para e os de Cc, sem o seu próprio endereço. Antes uma resposta ia só para quem escreveu e quem estava em cópia ficava de fora. O campo de resposta mostra para quem vai, e o botão Responder a todos passa a responder só a quem escreveu nesse e-mail. Nova mensagem tem Cc e Cco. Funciona com contas do Gmail e do Outlook.',
    },
  ],
} satisfies ChangelogEntry;
