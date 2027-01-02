import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-crm-recent-tickets-leads',
  date: '2027-01-02',
  title: {
    en: 'CRM: tickets and leads in Recently viewed',
    es: 'CRM: tickets y leads en Vistos hace poco',
    pt: 'CRM: tickets e leads em Vistos recentemente',
  },
  items: [
    {
      product: 'crm',
      en: 'The tickets and leads you open now show up in ⌘K under Recently viewed too, next to contacts, companies and deals, with their type and the stage they are in. Enter takes you back to the record, and the ones you can no longer see are left out.',
      es: 'Los tickets y leads que abrís ahora también aparecen en ⌘K, en Vistos hace poco, junto a contactos, empresas y deals, con su tipo y la etapa en la que están. Enter te lleva de vuelta al registro, y los que ya no podés ver no aparecen.',
      pt: 'Os tickets e leads que você abre agora também aparecem no ⌘K, em Vistos recentemente, junto com contatos, empresas e negócios, com o tipo e a etapa em que estão. Enter leva você de volta ao registro, e os que você não pode mais ver não aparecem.',
    },
  ],
} satisfies ChangelogEntry;
