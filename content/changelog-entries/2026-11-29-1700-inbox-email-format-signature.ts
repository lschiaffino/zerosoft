import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1700-inbox-email-format-signature',
  date: '2026-11-29',
  title: {
    en: 'Inbox: formatting and signatures in emails',
    es: 'Inbox: formato y firma en los correos',
    pt: 'Inbox: formatação e assinatura nos e-mails',
  },
  items: [
    {
      product: 'inbox',
      en: 'The reply field of an email has buttons for bold, italic, links and lists, and ⌘B and ⌘I work too. The email goes out formatted, with a plain-text copy for apps that only read text. Each Gmail account can have a signature, set in Settings › Gmail, that goes at the end of every reply and new email.',
      es: 'El campo de respuesta de un correo tiene botones de negrita, cursiva, links y listas, y también andan ⌘B y ⌘I. El correo sale con formato y con una copia en texto para las apps que solo leen texto. Cada cuenta de Gmail puede tener una firma, que configurás en Ajustes › Gmail y va al final de cada respuesta y correo nuevo.',
      pt: 'O campo de resposta de um e-mail tem botões de negrito, itálico, links e listas, e ⌘B e ⌘I também funcionam. O e-mail sai formatado, com uma cópia em texto para os apps que só leem texto. Cada conta do Gmail pode ter uma assinatura, configurada em Configurações › Gmail, que vai no fim de cada resposta e e-mail novo.',
    },
  ],
} satisfies ChangelogEntry;
