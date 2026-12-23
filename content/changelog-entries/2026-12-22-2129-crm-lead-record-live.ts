import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-2129-crm-lead-record-live',
  date: '2026-12-22',
  title: {
    en: 'CRM: the lead record page updates on its own',
    es: 'CRM: la ficha del lead se actualiza sola',
    pt: 'CRM: o registro do lead se atualiza sozinho',
  },
  items: [
    {
      product: 'crm',
      en: 'Like contacts, companies and deals, an open lead record now picks up a teammate’s changes within a few seconds: a new name, a property, the stage or a note in the timeline. Only what you can see counts, so a change to a property hidden from you, or to a contact you do not see, does not refresh it. If someone deletes the lead, a notice takes you back to the list instead of a 404.',
      es: 'Como los contactos, las empresas y los deals, la ficha de un lead abierta ahora toma en unos segundos los cambios de un compañero: un nombre nuevo, una propiedad, la etapa o una nota en el timeline. Solo cuenta lo que ves, así que un cambio en una propiedad oculta para vos, o en un contacto que no ves, no la refresca. Si alguien borra el lead, un aviso te lleva de vuelta a la lista en vez de un 404.',
      pt: 'Como os contatos, empresas e negócios, o registro de um lead aberto agora pega em poucos segundos as mudanças de um colega: um nome novo, uma propriedade, a etapa ou uma nota no timeline. Só conta o que você vê, então uma mudança em uma propriedade oculta para você, ou em um contato que você não vê, não o atualiza. Se alguém excluir o lead, um aviso leva você de volta à lista em vez de um 404.',
    },
  ],
} satisfies ChangelogEntry;
