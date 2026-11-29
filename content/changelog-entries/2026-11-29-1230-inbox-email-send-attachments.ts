import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1230-inbox-email-send-attachments',
  date: '2026-11-29',
  title: {
    en: 'Inbox: send attachments with your emails',
    es: 'Inbox: mandá adjuntos con tus correos',
    pt: 'Inbox: envie anexos com os seus e-mails',
  },
  items: [
    {
      product: 'inbox',
      en: 'The paperclip in the reply field of an email, and in New message for an email, attaches files: up to 10 files and 17 MB in total. Each one shows in a row that says when it is uploading and then its size, and you can remove it before sending. An email can go with files only, without text. The email you sent shows its attachments like a received one.',
      es: 'El clip del campo de respuesta de un correo, y el de Mensaje nuevo para un correo, adjunta archivos: hasta 10 archivos y 17 MB en total. Cada uno se ve en una fila que dice cuando está subiendo y después su tamaño, y lo podés sacar antes de mandar. Un correo puede salir solo con archivos, sin texto. El correo que mandaste muestra sus adjuntos como uno recibido.',
      pt: 'O clipe do campo de resposta de um e-mail, e o de Nova mensagem para um e-mail, anexa arquivos: até 10 arquivos e 17 MB no total. Cada um aparece em uma linha que diz quando está subindo e depois o tamanho, e você pode tirá-lo antes de enviar. Um e-mail pode sair só com arquivos, sem texto. O e-mail que você enviou mostra os anexos como um recebido.',
    },
  ],
} satisfies ChangelogEntry;
