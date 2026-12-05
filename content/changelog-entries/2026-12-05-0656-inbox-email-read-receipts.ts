import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-0656-inbox-email-read-receipts',
  date: '2026-12-05',
  title: {
    en: 'Inbox: read receipts for the emails you send',
    es: 'Inbox: confirmación de lectura en los correos que mandás',
    pt: 'Inbox: confirmação de leitura nos e-mails que você envia',
  },
  items: [
    {
      product: 'inbox',
      en: 'Turn on Read receipts for a Gmail account in Inbox settings, next to its signature. It is off by default. Replies, new emails and scheduled emails from that account then show in the thread as Opened, with the time since the first open, or Not opened yet. Hover to see how many times and the last open.',
      es: 'Prendé Confirmación de lectura para una cuenta de Gmail en los ajustes de Inbox, al lado de su firma. Viene apagada. Las respuestas, los correos nuevos y los programados de esa cuenta se ven en el hilo como Abierto, con el tiempo desde la primera apertura, o Sin abrir todavía. Pasá el mouse para ver cuántas veces y la última.',
      pt: 'Ligue Confirmação de leitura para uma conta do Gmail nas configurações do Inbox, ao lado da assinatura. Vem desligada. As respostas, os e-mails novos e os agendados dessa conta aparecem na conversa como Aberto, com o tempo desde a primeira abertura, ou Ainda não aberto. Passe o mouse para ver quantas vezes e a última.',
    },
    {
      product: 'inbox',
      en: 'It works with a tiny image served by zerosoft whose link carries only a random token. Scanners, prefetches right after sending and opens from the place you sent it from do not count. Apple Mail Privacy Protection can mark an email as opened when it arrives, and blocked images never show an open.',
      es: 'Funciona con una imagen diminuta servida por zerosoft cuyo link lleva solo un token al azar. No cuentan los scanners, las precargas justo después de mandarlo ni las aperturas desde el lugar desde el que lo mandaste. La Protección de privacidad de Apple Mail puede marcar un correo como abierto cuando llega, y con las imágenes bloqueadas no se ve la apertura.',
      pt: 'Funciona com uma imagem minúscula servida pelo zerosoft cujo link leva só um token aleatório. Não contam scanners, pré-carregamentos logo depois do envio nem aberturas do lugar de onde você enviou. A Proteção de Privacidade do Apple Mail pode marcar um e-mail como aberto quando ele chega, e com as imagens bloqueadas a abertura não aparece.',
    },
  ],
} satisfies ChangelogEntry;
