import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-0530-inbox-format-new-message',
  date: '2026-11-30',
  title: {
    en: 'Inbox: formatting in New message, and ⌘Z undoes it',
    es: 'Inbox: formato en Mensaje nuevo, y ⌘Z lo deshace',
    pt: 'Inbox: formatação em Nova mensagem, e ⌘Z desfaz',
  },
  items: [
    {
      product: 'inbox',
      en: 'New message for an email has the same bold, italic, link and list buttons as the reply field, and ⌘B and ⌘I work there too. In both places, ⌘Z undoes a formatting change like anything you typed.',
      es: 'Mensaje nuevo para un correo tiene los mismos botones de negrita, cursiva, link y lista que el campo de respuesta, y ahí también andan ⌘B y ⌘I. En los dos lugares, ⌘Z deshace un cambio de formato como cualquier cosa que escribiste.',
      pt: 'Nova mensagem para um e-mail tem os mesmos botões de negrito, itálico, link e lista que o campo de resposta, e ⌘B e ⌘I também funcionam ali. Nos dois lugares, ⌘Z desfaz uma mudança de formatação como qualquer coisa que você digitou.',
    },
  ],
} satisfies ChangelogEntry;
