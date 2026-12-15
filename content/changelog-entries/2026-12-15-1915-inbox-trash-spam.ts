import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-1915-inbox-trash-spam',
  date: '2026-12-15',
  title: {
    en: 'Inbox: trash and report spam for email',
    es: 'Inbox: papelera y reportar spam en el correo',
    pt: 'Inbox: lixeira e denunciar spam no e-mail',
  },
  items: [
    {
      product: 'inbox',
      en: 'Press # to move an email thread to the trash and ! to report it as spam, like in Superhuman. It also works on a selection, from the More menu, from / and from Cmd+K. Gmail gets it in its Trash or Spam and Outlook in Deleted Items or Junk Email. The thread leaves the inbox with Undo and waits 30 days in Removed from Inbox; restoring it there takes it out of the trash or spam in your account too. If someone replies and the email lands in your inbox again, the thread comes back by itself.',
      es: 'Apretá # para mandar un hilo de correo a la papelera y ! para reportarlo como spam, como en Superhuman. También anda con una selección, desde el menú Más, desde / y desde Cmd+K. En Gmail va a la Papelera o a Spam, y en Outlook a Elementos eliminados o a Correo no deseado. El hilo sale de la bandeja con Deshacer y espera 30 días en Sacados de Inbox; recuperarlo ahí también lo saca de la papelera o del spam en tu cuenta. Si alguien contesta y el correo vuelve a tu bandeja, el hilo vuelve solo.',
      pt: 'Aperte # para mandar uma conversa de e-mail para a lixeira e ! para denunciá-la como spam, como no Superhuman. Também funciona com uma seleção, pelo menu Mais, por / e por Cmd+K. No Gmail vai para a Lixeira ou para Spam, e no Outlook para Itens excluídos ou Lixo eletrônico. A conversa sai da caixa com Desfazer e espera 30 dias em Removidos do Inbox; recuperá-la ali também a tira da lixeira ou do spam na sua conta. Se alguém responder e o e-mail voltar para a sua caixa, a conversa volta sozinha.',
    },
  ],
} satisfies ChangelogEntry;
