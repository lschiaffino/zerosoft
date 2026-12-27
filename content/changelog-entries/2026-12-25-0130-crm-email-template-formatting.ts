import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-crm-email-template-formatting',
  date: '2026-12-25',
  title: {
    en: 'CRM: formatting in email templates and snippets',
    es: 'CRM: formato en las plantillas y los snippets de email',
    pt: 'CRM: formatação nos modelos e snippets de email',
  },
  items: [
    {
      product: 'crm',
      en: 'Email templates and snippets now have the same formatting bar as the email itself: bold, italics, strikethrough, bulleted and numbered lists, and links with their own text. A variable goes in where the cursor is, the preview with a contact shows the formatting, and when you use the template in an email or a sequence it arrives formatted. The templates you already had read exactly as before.',
      es: 'Las plantillas y los snippets de email ahora tienen la misma barra de formato que el email: negrita, cursiva, tachado, listas con viñetas y numeradas, y links con su propio texto. Una variable entra donde está el cursor, la vista previa con un contacto muestra el formato, y cuando usás la plantilla en un email o en una secuencia llega con formato. Las plantillas que ya tenías se leen igual que antes.',
      pt: 'Os modelos e snippets de email agora têm a mesma barra de formatação do email: negrito, itálico, tachado, listas com marcadores e numeradas, e links com texto próprio. Uma variável entra onde está o cursor, a prévia com um contato mostra a formatação, e quando você usa o modelo em um email ou em uma sequência ele chega formatado. Os modelos que você já tinha continuam iguais.',
    },
  ],
} satisfies ChangelogEntry;
