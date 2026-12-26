import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-0420-crm-workflow-related-recheck',
  date: '2026-12-26',
  title: {
    en: 'CRM workflows: criteria on an associated record are checked again when that record changes',
    es: 'Workflows del CRM: los criterios sobre un registro asociado se revisan cuando ese registro cambia',
    pt: 'Workflows do CRM: os critérios sobre um registro associado são verificados quando esse registro muda',
  },
  items: [
    {
      product: 'crm',
      en: 'A "record meets the criteria" workflow whose criteria look at the contact or company of the record now checks it again when that contact or company changes, like in HubSpot: a contact enrolls when its company becomes a customer, and a deal when its contact gets a new job title. With re-enrollment on, the record enters again after that change, also when a contact moves to another company.',
      es: 'Un workflow "el registro cumple los criterios" cuyos criterios miran el contacto o la empresa del registro ahora lo vuelve a revisar cuando ese contacto o esa empresa cambia, como en HubSpot: un contacto se inscribe cuando su empresa pasa a ser cliente, y un deal cuando su contacto tiene un cargo nuevo. Con la reinscripción prendida, el registro vuelve a entrar después de ese cambio, también cuando un contacto pasa a otra empresa.',
      pt: 'Um workflow "o registro cumpre os critérios" cujos critérios olham o contato ou a empresa do registro agora o verifica de novo quando esse contato ou essa empresa muda, como no HubSpot: um contato se inscreve quando sua empresa vira cliente, e um negócio quando seu contato tem um cargo novo. Com a reinscrição ligada, o registro entra de novo depois dessa mudança, também quando um contato passa para outra empresa.',
    },
  ],
} satisfies ChangelogEntry;
