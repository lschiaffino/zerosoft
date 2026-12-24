import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-crm-email-attachments',
  date: '2026-12-24',
  title: {
    en: 'CRM: attach files to the emails you send from a record',
    es: 'CRM: adjuntá archivos a los emails que mandás desde una ficha',
    pt: 'CRM: anexe arquivos aos emails que você envia de um registro',
  },
  items: [
    {
      product: 'crm',
      en: 'The email composer on a contact, company or deal now has Attach file: pick one or several (up to 10 files, 15 MB in total) and they go out with the email through your Gmail, your Outlook or the zerosoft sender, also when you schedule it for later. Each file is also saved in the files of that record, as in HubSpot, and the email on the timeline lists what was attached, with a link to each file.',
      es: 'El composer de email de un contacto, una empresa o un deal ahora tiene Adjuntar archivo: elegís uno o varios (hasta 10 archivos, 15 MB en total) y salen con el email por tu Gmail, tu Outlook o el remitente de zerosoft, también cuando lo programás para más tarde. Cada archivo queda además en los archivos de ese registro, como en HubSpot, y el email del timeline muestra lo que se adjuntó, con un link a cada archivo.',
      pt: 'O compositor de email de um contato, uma empresa ou um negócio agora tem Anexar arquivo: escolha um ou vários (até 10 arquivos, 15 MB no total) e eles vão com o email pelo seu Gmail, pelo seu Outlook ou pelo remetente do zerosoft, também quando você agenda para mais tarde. Cada arquivo também fica nos arquivos daquele registro, como no HubSpot, e o email no timeline mostra o que foi anexado, com um link para cada arquivo.',
    },
  ],
} satisfies ChangelogEntry;
