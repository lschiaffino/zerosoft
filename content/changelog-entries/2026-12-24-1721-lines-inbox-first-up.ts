import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-1721-lines-inbox-first-up',
  date: '2026-12-24',
  title: {
    en: 'Lines and Inbox: First up, the three chats waiting on you most',
    es: 'Lines e Inbox: Lo primero, los tres chats que más te esperan',
    pt: 'Lines e Inbox: Primeiro, as três conversas que mais esperam por você',
  },
  items: [
    {
      product: 'inbox',
      en: 'With nothing open, the right pane shows First up: from To reply, the three emails and chats that waited longest, with VIPs and questions ahead. Done takes one out with Undo, and clicking one opens it.',
      es: 'Sin nada abierto, el panel de la derecha muestra Lo primero: de Por responder, los tres correos y chats que más esperan, con los VIP y las preguntas adelante. Hecho saca uno con Deshacer y tocar uno lo abre.',
      pt: 'Sem nada aberto, o painel da direita mostra Primeiro: de Para responder, os três e-mails e conversas que mais esperam, com os VIP e as perguntas na frente. Feito tira uma com Desfazer e tocar numa a abre.',
    },
    {
      product: 'groups',
      en: 'With no chat open, the right pane shows First up: of the unanswered chats and groups that are yours or nobody\'s, the three that waited longest, with VIPs, yours and questions ahead. Close takes one out with Undo, and clicking one opens it.',
      es: 'Sin chat abierto, el panel de la derecha muestra Lo primero: de los chats y grupos sin responder que son tuyos o de nadie, los tres que más esperan, con los VIP, los tuyos y las preguntas adelante. Cerrar saca uno con Deshacer y tocar uno lo abre.',
      pt: 'Sem conversa aberta, o painel da direita mostra Primeiro: das conversas e grupos sem resposta que são seus ou de ninguém, os três que mais esperam, com os VIP, os seus e as perguntas na frente. Fechar tira um com Desfazer e tocar num o abre.',
    },
  ],
} satisfies ChangelogEntry;
