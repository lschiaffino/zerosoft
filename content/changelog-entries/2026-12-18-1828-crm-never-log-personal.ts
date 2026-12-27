import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-crm-never-log-personal',
  date: '2026-12-18',
  title: {
    en: 'CRM: your own never-log list',
    es: 'CRM: tu propia lista de nunca registrar',
    pt: 'CRM: sua própria lista de nunca registrar',
  },
  items: [
    {
      product: 'crm',
      en: 'CRM settings › Integrations now has Your never-log list, right below the workspace list, as in the email preferences of each HubSpot user. Anyone with the CRM adds addresses and domains (one per line, up to 500) that the Gmail and Outlook sync, the Gmail extension and their BCC address skip for their own emails, on top of the workspace list. It does not change what is logged from other people’s emails, and emails sent from the CRM are always logged.',
      es: 'Ajustes del CRM › Integraciones ahora tiene Tu lista de nunca registrar, justo debajo de la del workspace, como en las preferencias de email de cada usuario de HubSpot. Cualquiera con el CRM suma direcciones y dominios (uno por línea, hasta 500) que el sync de Gmail y Outlook, la extensión de Gmail y su dirección BCC saltean en sus propios emails, además de la lista del workspace. No cambia lo que se registra de los emails de los demás, y los emails enviados desde el CRM se registran siempre.',
      pt: 'Configurações do CRM › Integrações agora tem Sua lista de nunca registrar, logo abaixo da lista do workspace, como nas preferências de email de cada usuário do HubSpot. Qualquer pessoa com o CRM adiciona endereços e domínios (um por linha, até 500) que a sincronização do Gmail e do Outlook, a extensão do Gmail e o seu endereço BCC pulam nos seus próprios emails, além da lista do workspace. Não muda o que é registrado dos emails das outras pessoas, e os emails enviados pelo CRM são sempre registrados.',
    },
  ],
} satisfies ChangelogEntry;
