import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-crm-ticket-email-full',
  date: '2026-12-25',
  title: {
    en: 'CRM: attachments, send later and drafts on ticket emails',
    es: 'CRM: adjuntos, enviar más tarde y borradores en los emails de un ticket',
    pt: 'CRM: anexos, enviar mais tarde e rascunhos nos emails de um ticket',
  },
  items: [
    {
      product: 'crm',
      en: 'The email composer on a ticket now does what the one on a contact does: attach files, pick a time to send it later, keep a draft that comes back when you reopen the composer, and insert a link to a meeting page or a document. Scheduled emails are listed on the ticket, where you send them now, change the time or cancel them. A draft and a scheduled email belong to the person who wrote them.',
      es: 'El composer de email de un ticket ahora hace lo mismo que el de un contacto: adjuntar archivos, elegir una hora para mandarlo más tarde, guardar un borrador que vuelve cuando abrís el composer de nuevo, e insertar un link a una página de reuniones o a un documento. Los emails programados aparecen en el ticket, donde los mandás ya, les cambiás la hora o los cancelás. Un borrador y un email programado son de quien los escribió.',
      pt: 'O composer de email de um ticket agora faz o mesmo que o de um contato: anexar arquivos, escolher um horário para enviar mais tarde, guardar um rascunho que volta quando você abre o composer de novo, e inserir um link para uma página de reuniões ou para um documento. Os emails agendados aparecem no ticket, onde você envia agora, muda o horário ou cancela. Um rascunho e um email agendado são de quem os escreveu.',
    },
    {
      product: 'crm',
      en: 'Tickets have a Files card, like contacts, companies and deals. What you attach to a ticket email is saved there. Uploading and deleting files needs permission to edit the ticket.',
      es: 'Los tickets tienen una tarjeta Archivos, como los contactos, las empresas y los deals. Lo que adjuntás a un email del ticket queda guardado ahí. Para subir y borrar archivos hace falta poder editar el ticket.',
      pt: 'Os tickets têm um cartão Arquivos, como os contatos, as empresas e os negócios. O que você anexa a um email do ticket fica guardado ali. Para enviar e excluir arquivos é preciso poder editar o ticket.',
    },
  ],
} satisfies ChangelogEntry;
