import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-1850-lines-inbox-event-answer',
  date: '2026-12-12',
  title: {
    en: 'Lines and Inbox: answer a WhatsApp event (going, maybe, not going)',
    es: 'Lines e Inbox: responder a un evento de WhatsApp (voy, quizás, no voy)',
    pt: 'Lines e Inbox: responder a um evento do WhatsApp (vou, talvez, não vou)',
  },
  items: [
    {
      product: 'groups',
      en: 'The card of a WhatsApp event has Going, Maybe and Not going. Your answer shows at once, marked, and goes back if WhatsApp did not take it. Anyone who can see the chat answers for the line, and the chat log records who did. Answers that arrive with the history after linking a line now count too. It works on lines connected by QR once our WhatsApp server is updated; until then the buttons say to answer from the phone. Not tried with a real phone yet.',
      es: 'La tarjeta de un evento de WhatsApp tiene Voy, Quizás y No voy. Tu respuesta se ve enseguida, marcada, y vuelve atrás si WhatsApp no la tomó. Quien ve el chat responde por la línea, y el registro del chat anota quién fue. Las respuestas que llegan con el historial al vincular una línea ahora también cuentan. Anda en las líneas conectadas por QR cuando nuestro servidor de WhatsApp esté actualizado; hasta entonces los botones avisan que hay que responder desde el teléfono. Todavía no está probado con un teléfono real.',
      pt: 'O cartão de um evento do WhatsApp tem Vou, Talvez e Não vou. Sua resposta aparece na hora, marcada, e volta atrás se o WhatsApp não a aceitou. Quem vê a conversa responde pela linha, e o registro da conversa anota quem foi. As respostas que chegam com o histórico ao vincular uma linha agora também contam. Funciona nas linhas conectadas por QR quando o nosso servidor de WhatsApp estiver atualizado; até lá os botões avisam para responder pelo celular. Ainda não foi testado com um celular real.',
    },
    {
      product: 'inbox',
      en: 'The same in the WhatsApp chats of Inbox, answering as your WhatsApp.',
      es: 'Lo mismo en los chats de WhatsApp de Inbox, respondiendo como tu WhatsApp.',
      pt: 'O mesmo nas conversas do WhatsApp do Inbox, respondendo como o seu WhatsApp.',
    },
  ],
} satisfies ChangelogEntry;
