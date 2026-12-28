import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-0103-track-email-auto-replies',
  date: '2026-12-06',
  title: {
    en: 'Track: automatic replies to people who email a request',
    es: 'Track: respuestas automáticas a quien manda un pedido por email',
    pt: 'Track: respostas automáticas a quem envia um pedido por e-mail',
  },
  items: [
    {
      product: 'track',
      en: 'Email intake addresses can reply on their own when the issue is created, completed or canceled. Each reply can be turned off and given your own text, with {id} and {title}. New addresses start with all three on; addresses you already had stay off until you turn them on.',
      es: 'Las direcciones de entrada por email pueden contestar solas cuando el issue se crea, se completa o se cancela. Cada respuesta se puede apagar y tener tu propio texto, con {id} y {title}. Las direcciones nuevas arrancan con las tres prendidas; las que ya tenías quedan apagadas hasta que las prendas.',
      pt: 'Os endereços de entrada por e-mail podem responder sozinhos quando o issue é criado, concluído ou cancelado. Cada resposta pode ser desligada e ter o seu próprio texto, com {id} e {title}. Os endereços novos começam com as três ligadas; os que você já tinha ficam desligados até você ligá-los.',
    },
    {
      product: 'track',
      en: 'Each reply goes out once per issue, in the same email thread, and only to senders whose email passed DMARC, so a forged address never gets one. The issue shows which ones the sender already got.',
      es: 'Cada respuesta sale una sola vez por issue, en el mismo hilo de email, y solo a remitentes cuyo email pasó DMARC, así una dirección falsificada nunca recibe una. El issue muestra cuáles ya le llegaron a quien escribió.',
      pt: 'Cada resposta sai uma única vez por issue, na mesma thread de e-mail, e só para remetentes cujo e-mail passou no DMARC, assim um endereço falsificado nunca recebe uma. O issue mostra quais já chegaram a quem escreveu.',
    },
  ],
} satisfies ChangelogEntry;
