import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-crm-email-forward-existing-files',
  date: '2026-12-24',
  title: {
    en: 'CRM: forward an email and attach files the record already has',
    es: 'CRM: reenviá un email y adjuntá archivos que el registro ya tiene',
    pt: 'CRM: encaminhe um email e anexe arquivos que o registro já tem',
  },
  items: [
    {
      product: 'crm',
      en: 'Every email on the timeline of a contact, company or deal now has Forward next to Reply: it opens a new email with the original quoted below (who sent it, when, the subject and the text, with its formatting), its attachments already in place, and the recipient left for you to fill in. It goes out as its own thread.',
      es: 'Cada email del timeline de un contacto, una empresa o un deal ahora tiene Reenviar al lado de Responder: abre un email nuevo con el original citado abajo (quién lo mandó, cuándo, el asunto y el texto, con su formato), sus adjuntos ya puestos y el destinatario para que lo completes. Sale como un hilo aparte.',
      pt: 'Cada email do timeline de um contato, uma empresa ou um negócio agora tem Encaminhar ao lado de Responder: abre um email novo com o original citado abaixo (quem enviou, quando, o assunto e o texto, com sua formatação), os anexos já no lugar e o destinatário para você preencher. Ele sai como uma conversa separada.',
    },
    {
      product: 'crm',
      en: 'When you write an email from a record, Attach a file from this record lists the files that record already has, so you can attach one without uploading it again.',
      es: 'Cuando escribís un email desde una ficha, Adjuntar un archivo de este registro lista los archivos que esa ficha ya tiene, para adjuntar uno sin subirlo de nuevo.',
      pt: 'Ao escrever um email a partir de um registro, Anexar um arquivo deste registro lista os arquivos que o registro já tem, para anexar um sem enviá-lo de novo.',
    },
  ],
} satisfies ChangelogEntry;
