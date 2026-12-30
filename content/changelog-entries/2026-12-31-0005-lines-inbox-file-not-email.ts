import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-0005-lines-inbox-file-not-email',
  date: '2026-12-31',
  title: {
    en: 'Lines and Inbox: file names with @ are no longer email links',
    es: 'Lines e Inbox: los nombres de archivo con @ ya no son links de mail',
    pt: 'Lines e Inbox: nomes de arquivo com @ não são mais links de e-mail',
  },
  items: [
    {
      product: 'groups',
      en: 'A file name with an @ in a message, like "logo@2x.png" or "menu@v2.pdf", stays as text, as in WhatsApp. Before, it was an email link that opened a new email to that name. Real email addresses are still links.',
      es: 'Un nombre de archivo con @ en un mensaje, como "logo@2x.png" o "menu@v2.pdf", queda como texto, como en WhatsApp. Antes era un link de mail que abría un mail nuevo a ese nombre. Las direcciones de mail de verdad siguen siendo links.',
      pt: 'Um nome de arquivo com @ numa mensagem, como "logo@2x.png" ou "menu@v2.pdf", fica como texto, como no WhatsApp. Antes era um link de e-mail que abria um e-mail novo para esse nome. Endereços de e-mail de verdade continuam sendo links.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, a file name like "logo@2x.png" is no longer an email link.',
      es: 'En los chats de WhatsApp, un nombre de archivo como "logo@2x.png" ya no es un link de mail.',
      pt: 'Nas conversas do WhatsApp, um nome de arquivo como "logo@2x.png" não é mais um link de e-mail.',
    },
  ],
} satisfies ChangelogEntry;
