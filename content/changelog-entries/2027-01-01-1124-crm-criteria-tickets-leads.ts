import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-crm-criteria-tickets-leads',
  date: '2027-01-01',
  title: {
    en: 'CRM: ticket and lead workflows that enroll by criteria',
    es: 'CRM: workflows de tickets y leads que inscriben por criterios',
    pt: 'CRM: workflows de tickets e leads que inscrevem por critérios',
  },
  items: [
    {
      product: 'crm',
      en: 'The "Record meets the criteria" trigger now works on tickets and leads too. A ticket or lead enrolls when it meets the criteria as it is created, when one of its properties changes, when it moves to another stage, or when its contact or company changes a property the criteria look at. Enroll existing records also goes through the tickets or leads that already meet them, and re-enrollment works the same as for contacts, companies and deals.',
      es: 'El disparador "El registro cumple los criterios" ahora también anda con tickets y leads. Un ticket o un lead se inscribe cuando cumple los criterios al crearse, cuando cambia una de sus propiedades, cuando pasa a otra etapa o cuando su contacto o su empresa cambia una propiedad que miran los criterios. Inscribir los que ya cumplen también recorre los tickets o leads que ya los cumplen, y la reinscripción funciona igual que con contactos, empresas y deals.',
      pt: 'O gatilho "O registro cumpre os critérios" agora também funciona com tickets e leads. Um ticket ou lead se inscreve quando cumpre os critérios ao ser criado, quando muda uma de suas propriedades, quando passa para outra etapa ou quando seu contato ou sua empresa muda uma propriedade que os critérios olham. Inscrever os que já cumprem também percorre os tickets ou leads que já os cumprem, e a reinscrição funciona igual a contatos, empresas e negócios.',
    },
  ],
} satisfies ChangelogEntry;
