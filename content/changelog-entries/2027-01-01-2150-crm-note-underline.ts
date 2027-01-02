import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-crm-note-underline',
  date: '2027-01-01',
  title: {
    en: 'Underline in notes, issues and emails',
    es: 'Subrayado en notas, issues y emails',
    pt: 'Sublinhado em notas, issues e emails',
  },
  items: [
    {
      product: 'crm',
      en: 'Notes on any record can now be underlined: use the underline button in the formatting bar, press ⌘U, or type ++text++. The underline stays when you edit the note, and emails written from the CRM keep it too.',
      es: 'Ahora se puede subrayar en las notas de cualquier registro: con el botón de subrayado de la barra de formato, con ⌘U o escribiendo ++texto++. El subrayado se mantiene al editar la nota, y los emails escritos desde el CRM también lo conservan.',
      pt: 'Agora dá para sublinhar nas notas de qualquer registro: com o botão de sublinhado da barra de formatação, com ⌘U ou digitando ++texto++. O sublinhado continua ao editar a nota, e os emails escritos pelo CRM também o mantêm.',
    },
    {
      product: 'track',
      en: 'Issue descriptions and comments can be underlined too, with the same button, ⌘U or ++text++.',
      es: 'Las descripciones y los comentarios de los issues también se pueden subrayar, con el mismo botón, ⌘U o ++texto++.',
      pt: 'As descrições e os comentários dos issues também podem ser sublinhados, com o mesmo botão, ⌘U ou ++texto++.',
    },
  ],
} satisfies ChangelogEntry;
