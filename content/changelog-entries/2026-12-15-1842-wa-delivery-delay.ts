import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-1842-wa-delivery-delay',
  date: '2026-12-15',
  title: {
    en: 'Lines and Inbox: a WhatsApp line that receives late gets reconnected, and tells you if that does not help',
    es: 'Lines e Inbox: una línea de WhatsApp que recibe con demora se reconecta sola, y avisa si eso no alcanza',
    pt: 'Lines e Inbox: uma linha do WhatsApp que recebe com atraso se reconecta sozinha, e avisa se isso não resolver',
  },
  items: [
    {
      product: 'groups',
      en: 'Some WhatsApp lines started getting messages in batches, up to an hour late, while showing as connected. Lines and Inbox now notice it: they reconnect the line by themselves up to three times and bring in anything that was received but did not arrive. If it keeps happening, a notice above the list asks you to link the line again, with a button that opens the QR code.',
      es: 'Algunas líneas de WhatsApp empezaron a recibir los mensajes de a tandas, hasta una hora tarde, aunque figuraban conectadas. Ahora Lines e Inbox lo notan: reconectan la línea solos hasta tres veces y traen lo que se recibió y no llegó. Si sigue pasando, un aviso arriba de la lista te pide volver a vincularla, con un botón que abre el QR.',
      pt: 'Algumas linhas do WhatsApp começaram a receber as mensagens em lotes, até uma hora depois, mesmo aparecendo conectadas. Agora o Lines e o Inbox percebem: reconectam a linha sozinhos até três vezes e trazem o que foi recebido e não chegou. Se continuar acontecendo, um aviso acima da lista pede para vincular a linha de novo, com um botão que abre o QR.',
    },
  ],
} satisfies ChangelogEntry;
