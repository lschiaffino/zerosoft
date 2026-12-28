import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-0410-crm-object-assoc-any',
  date: '2026-12-26',
  title: {
    en: 'CRM: custom object records associate with leads, tickets and each other',
    es: 'CRM: los registros de objetos propios se asocian con leads, tickets y entre ellos',
    pt: 'CRM: os registros de objetos próprios se associam com leads, tickets e entre si',
  },
  items: [
    {
      product: 'crm',
      en: 'A custom object record can now be associated with leads, tickets and other custom object records, of the same object or of another one, like in HubSpot: a vehicle with its parts, or a vehicle with the ticket about it. The record page has a card for each, and the lead page shows its custom object records. The association is read from both sides, and a record is never offered to associate with itself.',
      es: 'Un registro de un objeto propio ahora se asocia con leads, tickets y otros registros de objetos propios, del mismo objeto o de otro, como en HubSpot: un vehículo con sus repuestos, o un vehículo con el ticket que habla de él. La ficha del registro tiene una tarjeta para cada uno, y la ficha del lead muestra sus registros de objetos propios. La asociación se ve desde las dos puntas, y un registro nunca se ofrece para asociarse consigo mismo.',
      pt: 'Um registro de um objeto próprio agora se associa com leads, tickets e outros registros de objetos próprios, do mesmo objeto ou de outro, como no HubSpot: um veículo com suas peças, ou um veículo com o ticket sobre ele. A página do registro tem um cartão para cada um, e a página do lead mostra seus registros de objetos próprios. A associação aparece dos dois lados, e um registro nunca é oferecido para se associar consigo mesmo.',
    },
  ],
} satisfies ChangelogEntry;
