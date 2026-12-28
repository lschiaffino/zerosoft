import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-0234-crm-lead-convert-no-pipeline',
  date: '2026-12-04',
  title: {
    en: 'CRM: converting a lead before you have a deal pipeline',
    es: 'CRM: convertir un lead antes de tener un pipeline de deals',
    pt: 'CRM: converter um lead antes de ter um pipeline de negócios',
  },
  items: [
    {
      product: 'crm',
      en: 'If the workspace has no deal pipeline yet, Convert to deal no longer shows empty Pipeline and Stage fields with an error. It says a pipeline is needed and has a button to create one.',
      es: 'Si el workspace todavía no tiene un pipeline de deals, Convertir en deal ya no muestra los campos Pipeline y Etapa vacíos con un error. Avisa que hace falta un pipeline y tiene un botón para crearlo.',
      pt: 'Se o workspace ainda não tem um pipeline de negócios, Converter em negócio não mostra mais os campos Pipeline e Etapa vazios com um erro. Avisa que é preciso um pipeline e tem um botão para criá-lo.',
    },
  ],
} satisfies ChangelogEntry;
