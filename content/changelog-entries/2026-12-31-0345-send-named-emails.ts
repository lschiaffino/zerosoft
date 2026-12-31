import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-0345-send-named-emails',
  date: '2026-12-31',
  title: {
    en: 'Send: paste recipients from an email into a link\'s allow or block list',
    es: 'Send: pegá los destinatarios de un mail en la lista de permitidos o bloqueados de un link',
    pt: 'Send: cole os destinatários de um email na lista de permitidos ou bloqueados de um link',
  },
  items: [
    {
      product: 'send',
      en: 'Recipients copied from Gmail or Outlook come as "Name <email>". Pasting them into a link\'s list used to fail on the name; now each email is kept and the name is dropped, also with quoted names and Outlook\'s semicolons.',
      es: 'Los destinatarios copiados de Gmail u Outlook vienen como "Nombre <email>". Al pegarlos en la lista de un link, el nombre daba error; ahora queda cada email y el nombre se descarta, también con nombres entre comillas y con el punto y coma de Outlook.',
      pt: 'Os destinatários copiados do Gmail ou do Outlook vêm como "Nome <email>". Ao colá-los na lista de um link, o nome dava erro; agora cada email fica e o nome é descartado, também com nomes entre aspas e com o ponto e vírgula do Outlook.',
    },
  ],
} satisfies ChangelogEntry;
