import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1600-older-attachments-reattach',
  date: '2026-11-29',
  title: {
    en: 'Lines and Inbox: files from older versions need to be attached again',
    es: 'Lines e Inbox: los archivos de versiones anteriores se vuelven a adjuntar',
    pt: 'Lines e Inbox: arquivos de versões anteriores precisam ser anexados de novo',
  },
  items: [
    {
      product: 'inbox',
      en: 'A file attached with an older version of Inbox, for example in a scheduled message, is no longer sent. The message shows "Attach it again" so you can add the file once more.',
      es: 'Un archivo adjuntado en una versión anterior de Inbox, por ejemplo en un mensaje programado, ya no se manda. El mensaje muestra "Adjuntalo de nuevo" para que lo vuelvas a agregar.',
      pt: 'Um arquivo anexado em uma versão anterior do Inbox, por exemplo em uma mensagem agendada, não é mais enviado. A mensagem mostra "Anexe de novo" para você adicionar o arquivo outra vez.',
    },
    {
      product: 'groups',
      en: 'The same for files attached with an older version of Lines.',
      es: 'Lo mismo con los archivos adjuntados en una versión anterior de Lines.',
      pt: 'O mesmo com os arquivos anexados em uma versão anterior do Lines.',
    },
  ],
} satisfies ChangelogEntry;
