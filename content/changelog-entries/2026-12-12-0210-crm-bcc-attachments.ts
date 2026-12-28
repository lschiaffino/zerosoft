import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-0210-crm-bcc-attachments',
  date: '2026-12-12',
  title: {
    en: 'CRM: attachments of emails logged with your BCC address are saved',
    es: 'CRM: se guardan los adjuntos de los emails registrados con tu dirección BCC',
    pt: 'CRM: os anexos dos emails registrados com seu endereço BCC são salvos',
  },
  items: [
    {
      product: 'crm',
      en: 'When an email reaches your BCC or forwarding address with attachments, they are saved with the email and listed under it on the timeline, with their name and size. They are stored like the other CRM attachments: private, readable only by people with access to the CRM. Up to 5 files of up to 10 MB each, of the allowed types, are saved per email.',
      es: 'Cuando un email llega a tu dirección BCC o de reenvío con adjuntos, se guardan con el email y aparecen debajo en el timeline, con su nombre y tamaño. Se guardan como los demás adjuntos del CRM: privados, solo los leen quienes tienen acceso al CRM. Por email se guardan hasta 5 archivos de hasta 10 MB cada uno, de los tipos permitidos.',
      pt: 'Quando um email chega ao seu endereço BCC ou de encaminhamento com anexos, eles são salvos com o email e aparecem abaixo dele na linha do tempo, com nome e tamanho. Ficam guardados como os outros anexos do CRM: privados, só quem tem acesso ao CRM pode ler. Por email são salvos até 5 arquivos de até 10 MB cada, dos tipos permitidos.',
    },
  ],
} satisfies ChangelogEntry;
