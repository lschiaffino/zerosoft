import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-1200-inbox-mail-recipients',
  date: '2026-12-11',
  title: {
    en: 'Inbox: see who an email was sent to and who was copied',
    es: 'Inbox: mirá a quién le llegó un correo y quién estaba en copia',
    pt: 'Inbox: veja para quem um e-mail foi enviado e quem estava em cópia',
  },
  items: [
    {
      product: 'inbox',
      en: 'Each email in a thread now shows a To and Cc line under the sender when it went to more than one person or had someone in copy. Hover a name to see its address. Emails with a single recipient stay as they were.',
      es: 'Cada correo de un hilo ahora muestra una línea Para y Cc debajo de quien lo mandó cuando fue a más de una persona o tenía a alguien en copia. Pasá el mouse por un nombre para ver su dirección. Los correos con un solo destinatario quedan como estaban.',
      pt: 'Cada e-mail de uma conversa agora mostra uma linha Para e Cc abaixo de quem enviou quando foi para mais de uma pessoa ou tinha alguém em cópia. Passe o mouse sobre um nome para ver o endereço. Os e-mails com um único destinatário ficam como estavam.',
    },
  ],
} satisfies ChangelogEntry;
