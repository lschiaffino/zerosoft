import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-1846-inbox-rich-email',
  date: '2026-12-12',
  title: {
    en: 'Inbox: images inside an email, underline, strikethrough and quotes',
    es: 'Inbox: imágenes dentro del correo, subrayado, tachado y citas',
    pt: 'Inbox: imagens dentro do e-mail, sublinhado, tachado e citações',
  },
  items: [
    {
      product: 'inbox',
      en: 'Paste or drop an image in a reply or a new email and it goes inside the email, where you put it, with a thumbnail under the text while you write. PNG, JPEG, GIF and WebP up to 3 MB, up to 10 per email. The formatting buttons add underline (⌘U), strikethrough (⌘⇧X) and quotes, and the email goes out with them. Your sent email shows in the thread with its images. Works with Gmail and Outlook accounts.',
      es: 'Pegá o arrastrá una imagen en una respuesta o un correo nuevo y va dentro del correo, donde la pusiste, con una miniatura debajo del texto mientras escribís. PNG, JPEG, GIF y WebP de hasta 3 MB, hasta 10 por correo. Los botones de formato suman subrayado (⌘U), tachado (⌘⇧X) y citas, y el correo sale con ellos. Tu correo enviado se ve en el hilo con sus imágenes. Anda con cuentas de Gmail y de Outlook.',
      pt: 'Cole ou arraste uma imagem em uma resposta ou um e-mail novo e ela vai dentro do e-mail, onde você colocou, com uma miniatura embaixo do texto enquanto escreve. PNG, JPEG, GIF e WebP de até 3 MB, até 10 por e-mail. Os botões de formatação somam sublinhado (⌘U), tachado (⌘⇧X) e citações, e o e-mail sai com eles. Seu e-mail enviado aparece na conversa com as imagens. Funciona com contas do Gmail e do Outlook.',
    },
  ],
} satisfies ChangelogEntry;
