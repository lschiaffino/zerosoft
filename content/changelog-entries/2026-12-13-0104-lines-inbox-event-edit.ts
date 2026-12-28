import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-0104-lines-inbox-event-edit',
  date: '2026-12-13',
  title: {
    en: 'Lines and Inbox: WhatsApp events changed or canceled on the phone update here',
    es: 'Lines e Inbox: los eventos de WhatsApp cambiados o cancelados en el teléfono se actualizan acá',
    pt: 'Lines e Inbox: eventos do WhatsApp alterados ou cancelados no celular se atualizam aqui',
  },
  items: [
    {
      product: 'groups',
      en: 'When someone changes a WhatsApp event after sending it (name, description, time or place) or cancels it, the card in the chat now shows the event as it is now, without reloading. A canceled event is struck through and loses Add to calendar and the Going, Maybe and Not going buttons. It works on lines connected by QR once our WhatsApp server is updated. Not tried with a real phone yet.',
      es: 'Cuando alguien cambia un evento de WhatsApp después de mandarlo (nombre, descripción, hora o lugar) o lo cancela, la tarjeta del chat ahora muestra el evento como está, sin recargar. Un evento cancelado se ve tachado y pierde Agregar al calendario y los botones Voy, Quizás y No voy. Anda en las líneas conectadas por QR cuando nuestro servidor de WhatsApp esté actualizado. Todavía no está probado con un teléfono real.',
      pt: 'Quando alguém altera um evento do WhatsApp depois de enviá-lo (nome, descrição, horário ou lugar) ou o cancela, o cartão na conversa agora mostra o evento como está, sem recarregar. Um evento cancelado aparece riscado e perde Adicionar à agenda e os botões Vou, Talvez e Não vou. Funciona nas linhas conectadas por QR quando o nosso servidor de WhatsApp estiver atualizado. Ainda não foi testado com um celular real.',
    },
    {
      product: 'inbox',
      en: 'The same in the WhatsApp chats of Inbox.',
      es: 'Lo mismo en los chats de WhatsApp de Inbox.',
      pt: 'O mesmo nas conversas do WhatsApp do Inbox.',
    },
  ],
} satisfies ChangelogEntry;
