import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-crm-email-formatting',
  date: '2026-12-24',
  title: {
    en: 'CRM: bold, lists and links with text in the emails you send from a record',
    es: 'CRM: negrita, listas y links con texto en los emails que mandás desde una ficha',
    pt: 'CRM: negrito, listas e links com texto nos emails que você envia de um registro',
  },
  items: [
    {
      product: 'crm',
      en: 'The email composer on a contact, company or deal now has a formatting bar, as in HubSpot: bold, italics, strikethrough, bulleted and numbered lists, and links with their own text. The email goes out with that formatting (and a plain-text version for mail apps that ask for it), reads the same on the timeline, and keeps it when you schedule it for later. Templates, snippets and the AI draft still drop in as you wrote them.',
      es: 'El composer de email de un contacto, una empresa o un deal ahora tiene una barra de formato, como en HubSpot: negrita, cursiva, tachado, listas con viñetas y numeradas, y links con su propio texto. El email sale con ese formato (y una versión en texto plano para los programas de correo que la piden), se lee igual en el timeline y lo conserva cuando lo programás para más tarde. Las plantillas, los snippets y el borrador con IA siguen entrando tal como los escribiste.',
      pt: 'O compositor de email de um contato, uma empresa ou um negócio agora tem uma barra de formatação, como no HubSpot: negrito, itálico, tachado, listas com marcadores e numeradas, e links com texto próprio. O email sai com essa formatação (e uma versão em texto simples para os programas de email que pedem), aparece igual no timeline e a mantém quando você agenda para mais tarde. Os modelos, os snippets e o rascunho com IA continuam entrando como você escreveu.',
    },
  ],
} satisfies ChangelogEntry;
