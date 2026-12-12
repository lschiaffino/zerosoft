import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-1915-inbox-forward-html',
  date: '2026-12-12',
  title: {
    en: 'Inbox: forwarded emails keep their formatting',
    es: 'Inbox: los correos reenviados conservan su formato',
    pt: 'Inbox: e-mails encaminhados mantêm a formatação',
  },
  items: [
    {
      product: 'inbox',
      en: 'Forwarding an email now sends the original with its formatting, under the Forwarded message header: its layout, links and images, including the ones that come inside the email, like a signature logo. Scripts and forms are removed first. Your note and signature go on top, and the forward shows the same way in its thread.',
      es: 'Al reenviar un correo, el original sale con su formato, debajo del encabezado de mensaje reenviado: su diseño, sus links y sus imágenes, también las que vienen dentro del correo, como el logo de una firma. Antes se le sacan los scripts y los formularios. Tu nota y tu firma van arriba, y el reenvío se ve igual en su hilo.',
      pt: 'Ao encaminhar um e-mail, o original sai com a formatação, embaixo do cabeçalho de mensagem encaminhada: o layout, os links e as imagens, também as que vêm dentro do e-mail, como o logo de uma assinatura. Antes são tirados scripts e formulários. Sua nota e sua assinatura vão em cima, e o encaminhamento aparece igual na conversa.',
    },
  ],
} satisfies ChangelogEntry;
