import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-0100-wa-chat-link',
  date: '2026-12-18',
  title: {
    en: 'Lines and Inbox: a chat link and QR code for each number',
    es: 'Lines e Inbox: link y código QR para chatear con cada número',
    pt: 'Lines e Inbox: link e código QR para conversar com cada número',
  },
  items: [
    {
      product: 'groups',
      en: 'Like the short link in WhatsApp Business, each line now has a link and a QR code that open a WhatsApp chat with it. Find them in Settings › Quick replies, under the automatic messages. You can add a message that shows up already written, copy or open the link, and download the QR code as an image to print or share.',
      es: 'Como el link corto de WhatsApp Business, cada línea ahora tiene un link y un código QR que abren un chat de WhatsApp con ella. Están en Ajustes › Respuestas rápidas, debajo de los mensajes automáticos. Podés sumar un mensaje que ya aparece escrito, copiar o abrir el link y descargar el código QR como imagen para imprimirlo o compartirlo.',
      pt: 'Como o link curto do WhatsApp Business, cada linha agora tem um link e um código QR que abrem uma conversa no WhatsApp com ela. Ficam em Configurações › Respostas rápidas, abaixo das mensagens automáticas. Você pode incluir uma mensagem que já aparece escrita, copiar ou abrir o link e baixar o código QR como imagem para imprimir ou compartilhar.',
    },
    {
      product: 'inbox',
      en: 'Each connected WhatsApp number now has a chat link and a QR code in Settings, with an optional message that shows up already written. The same as in Lines.',
      es: 'Cada número de WhatsApp conectado ahora tiene un link y un código QR para chatear en Ajustes, con un mensaje opcional que ya aparece escrito. Lo mismo que en Lines.',
      pt: 'Cada número de WhatsApp conectado agora tem um link e um código QR para conversar em Configurações, com uma mensagem opcional que já aparece escrita. O mesmo que no Lines.',
    },
  ],
} satisfies ChangelogEntry;
