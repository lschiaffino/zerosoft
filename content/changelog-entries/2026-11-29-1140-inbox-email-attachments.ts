import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1140-inbox-email-attachments',
  date: '2026-11-29',
  title: {
    en: 'Inbox: email attachments',
    es: 'Inbox: adjuntos de los correos',
    pt: 'Inbox: anexos dos e-mails',
  },
  items: [
    {
      product: 'inbox',
      en: 'Gmail emails in Inbox show their attachments under the text, with the file type, name and size. Click one to download it. Files over 4 MB open in Gmail in a new tab. Images placed inside the text are listed too, since Inbox shows emails as text. Emails that were already in Inbox show them when their thread gets a new message or when you import your mail again.',
      es: 'Los correos de Gmail en Inbox muestran sus adjuntos debajo del texto, con el tipo de archivo, el nombre y el tamaño. Hacé clic en uno para bajarlo. Los de más de 4 MB se abren en Gmail en otra pestaña. Las imágenes puestas dentro del texto también aparecen, porque Inbox muestra los correos como texto. Los correos que ya estaban en Inbox los muestran cuando su hilo recibe un mensaje nuevo o cuando volvés a importar tu correo.',
      pt: 'Os e-mails do Gmail no Inbox mostram os anexos embaixo do texto, com o tipo de arquivo, o nome e o tamanho. Clique em um para baixar. Os de mais de 4 MB abrem no Gmail em outra aba. As imagens colocadas dentro do texto também aparecem, porque o Inbox mostra os e-mails como texto. Os e-mails que já estavam no Inbox mostram os anexos quando a conversa recebe uma mensagem nova ou quando você importa o seu e-mail de novo.',
    },
  ],
} satisfies ChangelogEntry;
