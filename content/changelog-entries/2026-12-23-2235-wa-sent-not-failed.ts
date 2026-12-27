import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-2235-wa-sent-not-failed',
  date: '2026-12-23',
  title: {
    en: 'Lines and Inbox: a message that went out no longer shows as not sent',
    es: 'Lines e Inbox: un mensaje que salió ya no aparece como no enviado',
    pt: 'Lines e Inbox: uma mensagem que saiu não aparece mais como não enviada',
  },
  items: [
    {
      product: 'groups',
      en: 'In groups, WhatsApp sometimes reports a delivery error after the message has already gone out (for example, when it can’t reach one participant). Lines showed that message with the red “not sent” mark and the retry button, even though everyone else got it. Now a message WhatsApp already accepted keeps its ticks.',
      es: 'En los grupos, WhatsApp a veces avisa un error de entrega cuando el mensaje ya salió (por ejemplo, si no llega a un participante). Lines mostraba ese mensaje con el aviso rojo de no enviado y el botón de reintentar, aunque al resto le había llegado. Ahora un mensaje que WhatsApp ya aceptó conserva sus tildes.',
      pt: 'Nos grupos, o WhatsApp às vezes avisa um erro de entrega quando a mensagem já saiu (por exemplo, se não chega a um participante). O Lines mostrava essa mensagem com o aviso vermelho de não enviada e o botão de tentar de novo, embora o resto tivesse recebido. Agora uma mensagem que o WhatsApp já aceitou mantém seus tiques.',
    },
    {
      product: 'inbox',
      en: 'WhatsApp messages that already went out keep their ticks when WhatsApp later reports a delivery error, instead of showing as not sent.',
      es: 'Los mensajes de WhatsApp que ya salieron conservan sus tildes cuando WhatsApp avisa después un error de entrega, en vez de aparecer como no enviados.',
      pt: 'As mensagens do WhatsApp que já saíram mantêm seus tiques quando o WhatsApp avisa depois um erro de entrega, em vez de aparecer como não enviadas.',
    },
  ],
} satisfies ChangelogEntry;
