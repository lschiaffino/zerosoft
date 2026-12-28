import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-crm-email-drafts',
  date: '2026-12-25',
  title: {
    en: 'CRM: email drafts are saved',
    es: 'CRM: los borradores de email quedan guardados',
    pt: 'CRM: os rascunhos de email ficam salvos',
  },
  items: [
    {
      product: 'crm',
      en: 'An email you start on a contact, company or deal is no longer lost. Save draft keeps it, and so does closing the composer: when you open the email composer on that record again, on any device, the recipients, subject, text with its formatting and attached files are back. Only you see your draft, and it goes away when you send or schedule the email or choose Discard draft.',
      es: 'Un email que empezás en un contacto, una empresa o un deal ya no se pierde. Guardar borrador lo conserva, y cerrar el composer también: cuando volvés a abrir el composer de email en esa ficha, en cualquier dispositivo, están de nuevo los destinatarios, el asunto, el texto con su formato y los adjuntos. Tu borrador lo ves solo vos, y se va cuando mandás o programás el email o elegís Descartar borrador.',
      pt: 'Um email que você começa em um contato, uma empresa ou um negócio não se perde mais. Salvar rascunho guarda o email, e fechar o compositor também: ao abrir de novo o compositor de email nesse registro, em qualquer dispositivo, os destinatários, o assunto, o texto com sua formatação e os anexos estão de volta. Só você vê o seu rascunho, e ele some quando você envia ou agenda o email ou escolhe Descartar rascunho.',
    },
  ],
} satisfies ChangelogEntry;
