import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-crm-ticket-email',
  date: '2026-12-25',
  title: {
    en: 'CRM: send an email from a ticket',
    es: 'CRM: mandar un email desde un ticket',
    pt: 'CRM: enviar um email a partir de um ticket',
  },
  items: [
    {
      product: 'crm',
      en: 'A ticket with a contact now has Email in its composer, with formatting, CC, BCC, your signature and a follow-up task. It goes to the primary contact unless you change the address. The email stays on the ticket timeline and on the page of the contact it went to. Attachments and send later are not there yet for tickets.',
      es: 'Un ticket con un contacto ahora tiene Email en su composer, con formato, CC, CCO, tu firma y tarea de seguimiento. Va al contacto principal salvo que cambies la dirección. El email queda en el timeline del ticket y en la ficha del contacto al que fue. Los adjuntos y enviar más tarde todavía no están para tickets.',
      pt: 'Um ticket com um contato agora tem Email no composer, com formatação, CC, CCO, sua assinatura e tarefa de acompanhamento. Vai para o contato principal, a menos que você troque o endereço. O email fica na timeline do ticket e na página do contato para quem foi. Anexos e enviar mais tarde ainda não existem para tickets.',
    },
  ],
} satisfies ChangelogEntry;
