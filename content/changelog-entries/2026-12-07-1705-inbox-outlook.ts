import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-1705-inbox-outlook',
  date: '2026-12-07',
  title: {
    en: 'Inbox: Outlook and Microsoft 365 accounts',
    es: 'Inbox: cuentas de Outlook y Microsoft 365',
    pt: 'Inbox: contas do Outlook e do Microsoft 365',
  },
  items: [
    {
      product: 'inbox',
      en: 'Connect Outlook or Microsoft 365 in Inbox settings, next to Gmail and WhatsApp. Inbox brings the threads of your inbox from the last 60 days and then new mail every two minutes. Done moves the email to the Archive folder in Outlook, and read and unread stay the same on both sides.',
      es: 'Conectá Outlook o Microsoft 365 en los ajustes de Inbox, junto a Gmail y WhatsApp. Inbox trae los hilos de tu bandeja de los últimos 60 días y después el correo nuevo cada dos minutos. Hecho mueve el correo a la carpeta Archivo de Outlook, y leído y no leído quedan iguales en los dos lados.',
      pt: 'Conecte o Outlook ou o Microsoft 365 nas configurações do Inbox, junto com o Gmail e o WhatsApp. O Inbox traz as conversas da sua caixa de entrada dos últimos 60 dias e depois o e-mail novo a cada dois minutos. Feito move o e-mail para a pasta Arquivo do Outlook, e lido e não lido ficam iguais nos dois lados.',
    },
    {
      product: 'inbox',
      en: 'Reply and write new emails from your Outlook account with its signature and attachments (up to 10 files and 17 MB). Received attachments download from the email, and larger ones open in Outlook on the web. With several email accounts, New message asks which one to write from.',
      es: 'Respondé y escribí correos nuevos desde tu cuenta de Outlook con su firma y adjuntos (hasta 10 archivos y 17 MB). Los adjuntos recibidos se bajan desde el correo, y los más grandes se abren en Outlook en la web. Con varias cuentas de correo, Mensaje nuevo pregunta desde cuál escribir.',
      pt: 'Responda e escreva e-mails novos pela sua conta do Outlook com a assinatura e anexos (até 10 arquivos e 17 MB). Os anexos recebidos são baixados no e-mail, e os maiores abrem no Outlook na web. Com várias contas de e-mail, Nova mensagem pergunta de qual escrever.',
    },
  ],
} satisfies ChangelogEntry;
