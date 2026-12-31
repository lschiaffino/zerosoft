import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-1030-lines-inbox-ids-not-phones',
  date: '2026-12-30',
  title: {
    en: 'Lines and Inbox: tax IDs and invoice numbers are no longer phone links',
    es: 'Lines e Inbox: un CUIT o un número de factura ya no es un teléfono',
    pt: 'Lines e Inbox: CPF e número de nota não viram mais telefone',
  },
  items: [
    {
      product: 'groups',
      en: 'A CUIT or CUIL (20-12345678-9), a CPF (123.456.789-09), an invoice number (0003-00012345) or an order number after "#" now stays plain text in a message. Before, it looked like a link and offered "Chat with" a number that doesn’t exist. Phone numbers written with dashes or spaces are still links.',
      es: 'Un CUIT o CUIL (20-12345678-9), un CPF (123.456.789-09), un número de factura (0003-00012345) o un pedido con "#" ahora quedan como texto en el mensaje. Antes se veían como un link y ofrecían "Chatear con" un número que no existe. Los teléfonos escritos con guiones o espacios siguen siendo links.',
      pt: 'Um CUIT ou CUIL (20-12345678-9), um CPF (123.456.789-09), um número de nota (0003-00012345) ou um pedido com "#" agora ficam como texto na mensagem. Antes apareciam como link e ofereciam "Conversar com" um número que não existe. Telefones escritos com hífens ou espaços continuam sendo links.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, tax IDs, invoice numbers and "#" order numbers are no longer marked as phone numbers.',
      es: 'En los chats de WhatsApp, los CUIT, los números de factura y los pedidos con "#" ya no se marcan como teléfonos.',
      pt: 'Nas conversas do WhatsApp, CPF, CUIT, números de nota e pedidos com "#" não são mais marcados como telefone.',
    },
  ],
} satisfies ChangelogEntry;
