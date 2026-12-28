import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-2018-lines-inbox-preview-sender',
  date: '2026-12-06',
  title: {
    en: 'Lines and Inbox: the whole sender name in group rows',
    es: 'Lines e Inbox: el nombre entero de quien mandó en la fila de un grupo',
    pt: 'Lines e Inbox: o nome inteiro de quem enviou na linha de um grupo',
  },
  items: [
    {
      product: 'groups',
      en: 'In the chat list, the last message of a group reads "Ana: …" like WhatsApp Web. A long message used to cut the name of who sent it too ("Ana T…"); now the name shows whole and the message is what gets cut. A very long name is still cut so the message always shows.',
      es: 'En la lista de chats, el último mensaje de un grupo se lee "Ana: …" como en WhatsApp Web. Un mensaje largo cortaba también el nombre de quien lo mandó ("Ana T…"); ahora el nombre se ve entero y lo que se corta es el mensaje. Un nombre muy largo se sigue cortando para que el mensaje siempre se vea.',
      pt: 'Na lista de conversas, a última mensagem de um grupo aparece como "Ana: …", como no WhatsApp Web. Uma mensagem longa cortava também o nome de quem enviou ("Ana T…"); agora o nome aparece inteiro e o que se corta é a mensagem. Um nome muito longo continua sendo cortado para a mensagem sempre aparecer.',
    },
    {
      product: 'inbox',
      en: 'The same fix in Inbox, where a long message left only the first letter of the name ("A…").',
      es: 'El mismo arreglo en Inbox, donde un mensaje largo dejaba solo la primera letra del nombre ("A…").',
      pt: 'A mesma correção no Inbox, onde uma mensagem longa deixava só a primeira letra do nome ("A…").',
    },
  ],
} satisfies ChangelogEntry;
