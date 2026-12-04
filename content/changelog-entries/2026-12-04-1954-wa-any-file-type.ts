import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-1954-wa-any-file-type',
  date: '2026-12-04',
  title: {
    en: 'Lines and Inbox: send any type of file on WhatsApp',
    es: 'Lines e Inbox: mandá cualquier tipo de archivo por WhatsApp',
    pt: 'Lines e Inbox: envie qualquer tipo de arquivo pelo WhatsApp',
  },
  items: [
    {
      product: 'groups',
      en: 'You can now attach any file to a WhatsApp chat, as WhatsApp allows: a Google Apps Script (.gs), code, an .exe or an .apk. Before, files outside a short list showed "That file type is not allowed". The file goes out as a document with its original name, and documents of any type that arrive in a chat download correctly. Files we cannot preview are always downloaded, never opened in the browser. Size limits stay the same.',
      es: 'Ahora podés adjuntar cualquier archivo a un chat de WhatsApp, como deja WhatsApp: un Google Apps Script (.gs), código, un .exe o un .apk. Antes, lo que no estaba en una lista corta mostraba "Ese tipo de archivo no está permitido". El archivo sale como documento con su nombre original, y los documentos de cualquier tipo que llegan a un chat se bajan bien. Lo que no se puede previsualizar siempre se descarga, nunca se abre en el navegador. Los límites de tamaño siguen igual.',
      pt: 'Agora você pode anexar qualquer arquivo a uma conversa do WhatsApp, como o WhatsApp permite: um Google Apps Script (.gs), código, um .exe ou um .apk. Antes, o que não estava numa lista curta mostrava "Esse tipo de arquivo não é permitido". O arquivo sai como documento com o nome original, e os documentos de qualquer tipo que chegam numa conversa são baixados direito. O que não dá para pré-visualizar sempre é baixado, nunca é aberto no navegador. Os limites de tamanho continuam iguais.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox: any file type goes out on WhatsApp as a document with its name, including large files and scheduled messages, and received documents of any type download.',
      es: 'Lo mismo en Inbox: cualquier tipo de archivo sale por WhatsApp como documento con su nombre, también los archivos grandes y los mensajes programados, y los documentos recibidos de cualquier tipo se bajan.',
      pt: 'O mesmo no Inbox: qualquer tipo de arquivo sai pelo WhatsApp como documento com o nome, inclusive arquivos grandes e mensagens agendadas, e os documentos recebidos de qualquer tipo são baixados.',
    },
  ],
} satisfies ChangelogEntry;
