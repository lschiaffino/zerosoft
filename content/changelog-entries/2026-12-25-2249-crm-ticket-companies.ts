import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-crm-ticket-companies',
  date: '2026-12-25',
  title: {
    en: 'CRM: several companies on a ticket',
    es: 'CRM: varias empresas en un ticket',
    pt: 'CRM: várias empresas em um ticket',
  },
  items: [
    {
      product: 'crm',
      en: 'A ticket can now have several companies, like it has several contacts. The Company card on the ticket page adds companies, marks the primary one, lets you change it and remove any of them. The primary company is the one shown in the ticket list. The ticket shows up on the page of each of its companies.',
      es: 'Un ticket ahora puede tener varias empresas, igual que tiene varios contactos. La tarjeta Empresa de la ficha del ticket suma empresas, marca la principal, te deja cambiarla y quitar cualquiera. La empresa principal es la que se ve en la lista de tickets. El ticket aparece en la ficha de cada una de sus empresas.',
      pt: 'Um ticket agora pode ter várias empresas, assim como tem vários contatos. O cartão Empresa da página do ticket adiciona empresas, marca a principal, deixa você trocá-la e remover qualquer uma. A empresa principal é a que aparece na lista de tickets. O ticket aparece na página de cada uma das suas empresas.',
    },
  ],
} satisfies ChangelogEntry;
