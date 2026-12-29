import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-crm-lead-contacts-companies',
  date: '2026-12-28',
  title: {
    en: 'CRM: several contacts and companies on a lead',
    es: 'CRM: varios contactos y empresas en un lead',
    pt: 'CRM: vários contatos e empresas em um lead',
  },
  items: [
    {
      product: 'crm',
      en: 'A lead can now have several contacts and several companies, like a ticket. The Contacts and Companies cards on the lead page and in its preview add records, mark the primary one, let you change it and remove any of them. The primary is the one shown in the leads list, and the lead shows up on the page of each of its contacts and companies. Converting the lead to a deal takes all of them along.',
      es: 'Un lead ahora puede tener varios contactos y varias empresas, igual que un ticket. Las tarjetas Contactos y Empresas de la ficha del lead y de su vista previa suman registros, marcan el principal, te dejan cambiarlo y quitar cualquiera. El principal es el que se ve en la lista de leads, y el lead aparece en la ficha de cada uno de sus contactos y empresas. Al convertir el lead en deal, pasan todos.',
      pt: 'Um lead agora pode ter vários contatos e várias empresas, como um ticket. Os cartões Contatos e Empresas da página do lead e da sua pré-visualização adicionam registros, marcam o principal, deixam você trocá-lo e remover qualquer um. O principal é o que aparece na lista de leads, e o lead aparece na página de cada um dos seus contatos e empresas. Ao converter o lead em negócio, todos vão junto.',
    },
  ],
} satisfies ChangelogEntry;
