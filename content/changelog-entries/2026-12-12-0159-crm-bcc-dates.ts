import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-0159-crm-bcc-dates',
  date: '2026-12-12',
  title: {
    en: 'CRM: forwarded emails keep their date in Spanish and Portuguese',
    es: 'CRM: los emails reenviados conservan su fecha en español y portugués',
    pt: 'CRM: os emails encaminhados mantêm a data em espanhol e português',
  },
  items: [
    {
      product: 'crm',
      en: 'When you forward an email to your BCC address, the CRM now reads its original date in Spanish and Portuguese too (Gmail, Outlook and Apple Mail formats, such as "Enviado el:" or "Data:"), and also from a quoted email that starts with "On … wrote:", "El … escribió:" or "Em … escreveu:". Before, those emails were dated when they arrived.',
      es: 'Cuando reenviás un email a tu dirección BCC, el CRM ahora lee su fecha original también en español y portugués (formatos de Gmail, Outlook y Apple Mail, como "Enviado el:" o "Data:"), y también de un email citado que empieza con "On … wrote:", "El … escribió:" o "Em … escreveu:". Antes, esos emails quedaban con la fecha de llegada.',
      pt: 'Quando você encaminha um email para seu endereço BCC, o CRM agora lê a data original também em espanhol e português (formatos do Gmail, Outlook e Apple Mail, como "Enviado el:" ou "Data:"), e também de um email citado que começa com "On … wrote:", "El … escribió:" ou "Em … escreveu:". Antes, esses emails ficavam com a data de chegada.',
    },
  ],
} satisfies ChangelogEntry;
