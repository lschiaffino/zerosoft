import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-0032-inbox-forward-html',
  date: '2026-12-13',
  title: {
    en: 'Inbox: a forwarded email keeps its formatting',
    es: 'Inbox: un correo reenviado conserva su formato',
    pt: 'Inbox: um e-mail encaminhado mantém a formatação',
  },
  items: [
    {
      product: 'inbox',
      en: 'Forwarding an email that came with formatting now sends it as it arrived: headings, tables, links and the images inside it, under your note and the original From, Date and Subject. Images the email carried go inside the forward instead of as attachments. The forward shows in its thread with that formatting too. Works with Gmail and Outlook accounts.',
      es: 'Reenviar un correo que llegó con formato ahora lo manda como llegó: títulos, tablas, links y las imágenes de adentro, debajo de tu nota y del De, Fecha y Asunto del original. Las imágenes que traía el correo van dentro del reenvío en lugar de como adjuntos. El reenvío se ve con ese formato en su hilo también. Anda con cuentas de Gmail y de Outlook.',
      pt: 'Encaminhar um e-mail que chegou com formatação agora o envia como chegou: títulos, tabelas, links e as imagens de dentro, abaixo da sua nota e do De, Data e Assunto do original. As imagens que o e-mail trazia vão dentro do encaminhamento em vez de como anexos. O encaminhamento aparece com essa formatação na conversa também. Funciona com contas do Gmail e do Outlook.',
    },
  ],
} satisfies ChangelogEntry;
