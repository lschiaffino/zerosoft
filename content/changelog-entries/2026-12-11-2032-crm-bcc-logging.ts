import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-2032-crm-bcc-logging',
  date: '2026-12-11',
  title: {
    en: 'CRM: log emails from any email client with your BCC address',
    es: 'CRM: registrá emails desde cualquier cliente de correo con tu dirección BCC',
    pt: 'CRM: registre emails de qualquer cliente de email com seu endereço BCC',
  },
  items: [
    {
      product: 'crm',
      en: 'Each person has a personal address in CRM settings › Integrations. Put it in BCC when you send an email from any client and the email is logged as sent on the timeline of the contacts in To and Cc. Forward an email you received to it and the original email is logged, received from its sender. Only emails sent from your own address are logged, never on contacts you cannot see, and the never-log list applies. Admins choose whether recipients who are not contacts are created as contacts or skipped. The address can be copied and replaced with a new one at any time.',
      es: 'Cada persona tiene una dirección propia en Ajustes del CRM › Integraciones. Ponela en CCO al mandar un email desde cualquier cliente y el email queda registrado como enviado en el timeline de los contactos de Para y CC. Reenviale un email que recibiste y se registra el email original, recibido de quien lo mandó. Solo se registran los emails que salen de tu propia dirección, nunca en contactos que no ves, y se respeta la lista "Nunca registrar". Los admins eligen si los destinatarios que no son contactos se crean como contactos o se saltean. La dirección se copia y se cambia por otra cuando quieras.',
      pt: 'Cada pessoa tem um endereço próprio em Configurações do CRM › Integrações. Coloque-o em CCO ao enviar um email de qualquer cliente e o email fica registrado como enviado na linha do tempo dos contatos em Para e Cc. Encaminhe para ele um email que você recebeu e o email original é registrado, recebido de quem o enviou. Só são registrados os emails enviados do seu próprio endereço, nunca em contatos que você não vê, e a lista "Nunca registrar" é respeitada. Os admins escolhem se os destinatários que não são contatos são criados como contatos ou ignorados. O endereço pode ser copiado e trocado por outro quando quiser.',
    },
  ],
} satisfies ChangelogEntry;
