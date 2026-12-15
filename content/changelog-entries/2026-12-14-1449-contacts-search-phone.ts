import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-1449-contacts-search-phone',
  date: '2026-12-14',
  title: {
    en: 'Lines and Inbox: Contacts search matches phones only when you type a phone',
    es: 'Lines e Inbox: la búsqueda de Contactos compara teléfonos solo si escribís un teléfono',
    pt: 'Lines e Inbox: a busca de Contatos compara telefones só quando você digita um telefone',
  },
  items: [
    {
      product: 'groups',
      en: 'Searching Contacts for a name with a few digits in it (like "ana2024") also brought anyone whose phone had those digits. Now the phone is compared only when what you type is a phone: digits, spaces and + ( ) - .',
      es: 'Buscar en Contactos un nombre con algunos números (como "ana2024") traía también a cualquiera cuyo teléfono tuviera esos dígitos. Ahora el teléfono se compara solo si lo que escribís es un teléfono: dígitos, espacios y + ( ) - .',
      pt: 'Buscar em Contatos um nome com alguns números (como "ana2024") trazia também qualquer pessoa cujo telefone tivesse esses dígitos. Agora o telefone só é comparado quando o que você digita é um telefone: dígitos, espaços e + ( ) - .',
    },
    {
      product: 'inbox',
      en: 'The same in the Contacts list of Inbox.',
      es: 'Lo mismo en la lista de Contactos de Inbox.',
      pt: 'O mesmo na lista de Contatos do Inbox.',
    },
  ],
} satisfies ChangelogEntry;
