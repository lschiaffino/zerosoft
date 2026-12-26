import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-crm-ticket-thread-reply',
  date: '2026-12-26',
  title: {
    en: 'CRM: reply inside the email thread from a ticket',
    es: 'CRM: respondé dentro del hilo de email desde un ticket',
    pt: 'CRM: responda dentro da conversa de email a partir de um ticket',
  },
  items: [
    {
      product: 'crm',
      en: 'An email sent from a ticket now shows on the ticket timeline as a thread, with what the contact answered, and has Reply and Forward. The reply goes out inside the same thread, so it stays grouped in Gmail, Outlook and other mail programs.',
      es: 'Un email mandado desde un ticket ahora sale en el timeline del ticket como hilo, con lo que respondió el contacto, y tiene Responder y Reenviar. La respuesta sale dentro del mismo hilo, así que queda agrupada en Gmail, Outlook y otros programas de correo.',
      pt: 'Um email enviado de um ticket agora aparece no timeline do ticket como conversa, com o que o contato respondeu, e tem Responder e Encaminhar. A resposta sai dentro da mesma conversa, então fica agrupada no Gmail, no Outlook e em outros programas de email.',
    },
    {
      product: 'crm',
      en: 'Replies in a long thread now carry the whole chain of the conversation, on every record, so mail programs that group by it keep the thread together.',
      es: 'Las respuestas en un hilo largo ahora llevan toda la cadena de la conversación, en todas las fichas, así los programas de correo que agrupan por ella mantienen el hilo junto.',
      pt: 'As respostas em uma conversa longa agora levam toda a cadeia da conversa, em todos os registros, assim os programas de email que agrupam por ela mantêm a conversa junta.',
    },
  ],
} satisfies ChangelogEntry;
