import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-1030-lines-inbox-scroll-spot',
  date: '2026-12-29',
  title: {
    en: 'Lines and Inbox: a chat reopens where you were reading',
    es: 'Lines e Inbox: un chat se vuelve a abrir donde lo estabas leyendo',
    pt: 'Lines e Inbox: um chat abre de novo onde você estava lendo',
  },
  items: [
    {
      product: 'groups',
      en: 'If you were reading older messages in a chat, opened another one and came back, the chat jumped to the end and you lost your place. Now it opens on the same message, for up to 30 minutes. Unread messages and a message you opened from search or a link still come first, and if you were at the end it opens at the end, as before. Nothing is saved in the browser.',
      es: 'Si estabas leyendo mensajes viejos de un chat, abrías otro y volvías, el chat saltaba al final y perdías dónde estabas. Ahora se abre en el mismo mensaje, hasta 30 minutos después. Los mensajes sin leer y un mensaje que abriste desde la búsqueda o un link siguen yendo primero, y si estabas al final se abre al final, como antes. No se guarda nada en el navegador.',
      pt: 'Se você estava lendo mensagens antigas de um chat, abria outro e voltava, o chat pulava para o final e você perdia onde estava. Agora ele abre na mesma mensagem, por até 30 minutos. As mensagens não lidas e uma mensagem aberta pela busca ou por um link continuam vindo primeiro, e se você estava no final ele abre no final, como antes. Nada fica salvo no navegador.',
    },
    {
      product: 'inbox',
      en: 'WhatsApp chats in Inbox do the same: coming back to a chat opens it on the message you were reading, not at the end.',
      es: 'Los chats de WhatsApp en Inbox hacen lo mismo: volver a un chat lo abre en el mensaje que estabas leyendo, no al final.',
      pt: 'Os chats de WhatsApp no Inbox fazem o mesmo: voltar a um chat abre na mensagem que você estava lendo, não no final.',
    },
  ],
} satisfies ChangelogEntry;
