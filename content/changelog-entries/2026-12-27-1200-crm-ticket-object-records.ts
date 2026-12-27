import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1200-crm-ticket-object-records',
  date: '2026-12-27',
  title: {
    en: 'CRM: the ticket page shows its custom object records',
    es: 'CRM: la ficha del ticket muestra sus registros de objetos propios',
    pt: 'CRM: a página do ticket mostra seus registros de objetos próprios',
  },
  items: [
    {
      product: 'crm',
      en: 'The ticket page now has a card for each custom object, like in HubSpot, with the records associated with the ticket. You can add and remove them from there, and the record page shows the ticket too. Without permission to edit the ticket, the cards do not offer to add records.',
      es: 'La ficha del ticket ahora tiene una tarjeta por cada objeto propio, como en HubSpot, con los registros asociados al ticket. Desde ahí se agregan y se quitan, y la ficha del registro muestra el ticket también. Sin permiso para editar el ticket, las tarjetas no ofrecen agregar registros.',
      pt: 'A página do ticket agora tem um cartão para cada objeto próprio, como no HubSpot, com os registros associados ao ticket. Dali eles se adicionam e se removem, e a página do registro mostra o ticket também. Sem permissão para editar o ticket, os cartões não oferecem adicionar registros.',
    },
  ],
} satisfies ChangelogEntry;
