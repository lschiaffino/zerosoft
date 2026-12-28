import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-crm-email-never-log',
  date: '2026-12-08',
  title: {
    en: 'CRM: never-log list for emails',
    es: 'CRM: lista de emails que nunca se registran',
    pt: 'CRM: lista de emails que nunca são registrados',
  },
  items: [
    {
      product: 'crm',
      en: 'CRM settings › Integrations › Never log takes a list of addresses and domains (one per line, up to 500) whose emails are not logged in the CRM, like the never-log list in HubSpot. The Gmail and Outlook sync and the Gmail extension skip those addresses: an email received from one of them is not logged, and an email that also goes to other contacts is logged only for them. Emails you send from the CRM are always logged. Only admins can edit the list, and it applies to the whole workspace (there is no personal list yet).',
      es: 'Ajustes del CRM › Integraciones › Nunca registrar recibe una lista de direcciones y dominios (uno por línea, hasta 500) cuyos emails no se registran en el CRM, como la lista "Never log" de HubSpot. El sync de Gmail y Outlook y la extensión de Gmail saltean esas direcciones: un email que llega de una de ellas no se registra, y uno que también va a otros contactos se registra solo para ellos. Los emails que mandás desde el CRM se registran siempre. Solo los admins editan la lista, y vale para todo el workspace (todavía no hay lista personal).',
      pt: 'Configurações do CRM › Integrações › Nunca registrar recebe uma lista de endereços e domínios (um por linha, até 500) cujos emails não são registrados no CRM, como a lista "Never log" do HubSpot. A sincronização do Gmail e do Outlook e a extensão do Gmail pulam esses endereços: um email recebido de um deles não é registrado, e um que também vai para outros contatos é registrado só para eles. Os emails que você envia pelo CRM são sempre registrados. Só admins editam a lista, e ela vale para todo o workspace (ainda não há lista pessoal).',
    },
  ],
} satisfies ChangelogEntry;
