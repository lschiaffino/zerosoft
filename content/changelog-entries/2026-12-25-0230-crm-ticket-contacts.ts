import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-crm-ticket-contacts',
  date: '2026-12-25',
  title: {
    en: 'CRM: several contacts on a ticket',
    es: 'CRM: varios contactos en un ticket',
    pt: 'CRM: vários contatos em um ticket',
  },
  items: [
    {
      product: 'crm',
      en: 'A ticket can now have several contacts, not just one. On the ticket, the Contact card keeps adding people, marks which one is the primary contact, lets you change it and remove anyone. The ticket shows up under Tickets on every one of its contacts. The API has it too: /api/crm/tickets/{id}/contacts.',
      es: 'Un ticket ahora puede tener varios contactos, no uno solo. En el ticket, la tarjeta Contacto sigue sumando personas, marca cuál es el contacto principal, te deja cambiarlo y quitar a cualquiera. El ticket aparece en Tickets de cada uno de sus contactos. También está en la API: /api/crm/tickets/{id}/contacts.',
      pt: 'Um ticket agora pode ter vários contatos, não só um. No ticket, o cartão Contato continua adicionando pessoas, marca qual é o contato principal, deixa você trocar e remover qualquer um. O ticket aparece em Tickets de cada um dos seus contatos. Também está na API: /api/crm/tickets/{id}/contacts.',
    },
  ],
} satisfies ChangelogEntry;
