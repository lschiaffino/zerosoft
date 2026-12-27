import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1040-wa-link-marks',
  date: '2026-12-27',
  title: {
    en: 'Lines and Inbox: formatting no longer breaks a link',
    es: 'Lines e Inbox: el formato ya no corta un link',
    pt: 'Lines e Inbox: a formatação não corta mais um link',
  },
  items: [
    {
      product: 'groups',
      en: 'Links to files and videos often have "_", "*" or "~" in their address, for example a shared Drive file. Part of the address could show in italics and the link was cut in two, so it opened the wrong page. Now formatting marks inside a link are left alone, and *bold* or _italics_ around it or elsewhere in the message still work.',
      es: 'Los links a archivos y videos suelen tener "_", "*" o "~" en la dirección, por ejemplo un archivo compartido de Drive. Una parte de la dirección podía verse en cursiva y el link quedaba cortado en dos, así que abría otra página. Ahora los marcadores de formato adentro de un link se dejan como están, y la *negrita* o la _cursiva_ alrededor o en el resto del mensaje siguen andando.',
      pt: 'Links para arquivos e vídeos costumam ter "_", "*" ou "~" no endereço, por exemplo um arquivo compartilhado do Drive. Uma parte do endereço podia aparecer em itálico e o link ficava cortado em dois, então abria outra página. Agora os marcadores de formatação dentro de um link ficam como estão, e o *negrito* ou o _itálico_ em volta ou no resto da mensagem continuam funcionando.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, a link with "_", "*" or "~" in its address stays whole instead of showing part of it in italics, bold or strikethrough.',
      es: 'En los chats de WhatsApp, un link con "_", "*" o "~" en la dirección queda entero, en vez de mostrar una parte en cursiva, negrita o tachado.',
      pt: 'Nas conversas do WhatsApp, um link com "_", "*" ou "~" no endereço fica inteiro, em vez de mostrar uma parte em itálico, negrito ou tachado.',
    },
  ],
} satisfies ChangelogEntry;
