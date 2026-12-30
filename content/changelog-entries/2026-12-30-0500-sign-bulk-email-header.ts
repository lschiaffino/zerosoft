import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-0500-sign-bulk-email-header',
  date: '2026-12-30',
  title: {
    en: 'Sign: bulk send reads an "E-mail" column',
    es: 'Sign: el envío masivo lee una columna "E-mail"',
    pt: 'Sign: o envio em massa lê uma coluna "E-mail"',
  },
  items: [
    {
      product: 'sign',
      en: 'In a template’s bulk send, a CSV whose column says "E-mail" (as contact exports from Google and Outlook often do) used to be rejected for missing the email header. "E-mail" now counts as "email", also next to a role, as in "Manager e-mail".',
      es: 'En el envío masivo de una plantilla, un CSV con la columna "E-mail" (como suelen exportar los contactos de Google y Outlook) se rechazaba por no tener el encabezado de email. Ahora "E-mail" cuenta como "email", también junto a un rol, como en "Manager e-mail".',
      pt: 'No envio em massa de um modelo, um CSV com a coluna "E-mail" (como costumam exportar os contatos do Google e do Outlook) era rejeitado por não ter o cabeçalho de email. Agora "E-mail" conta como "email", também junto a um papel, como em "Manager e-mail".',
    },
  ],
} satisfies ChangelogEntry;
