import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-1650-lines-inbox-send-wa-events',
  date: '2026-12-10',
  title: {
    en: 'Lines and Inbox: send WhatsApp events from the + menu',
    es: 'Lines e Inbox: mandá eventos de WhatsApp desde el menú +',
    pt: 'Lines e Inbox: envie eventos do WhatsApp pelo menu +',
  },
  items: [
    {
      product: 'groups',
      en: 'The + menu of a chat has Event, after Poll, like on the phone. Write the name, a description, when it starts, when it ends if you want, and the place; it goes out as a WhatsApp event and shows as its card in the chat, with Add to calendar. If your WhatsApp server is not updated yet, the dialog says so and nothing is sent. Sending to a real phone is not tested yet.',
      es: 'El menú + de un chat tiene Evento, después de Encuesta, como en el teléfono. Escribís el nombre, una descripción, cuándo empieza, cuándo termina si querés y el lugar; sale como un evento de WhatsApp y se ve como su tarjeta en el chat, con Agregar al calendario. Si tu servidor de WhatsApp todavía no está actualizado, el diálogo lo avisa y no se manda nada. Mandarlo a un teléfono real todavía no está probado.',
      pt: 'O menu + de uma conversa tem Evento, depois de Enquete, como no celular. Você escreve o nome, uma descrição, quando começa, quando termina se quiser e o local; sai como um evento do WhatsApp e aparece como o seu cartão na conversa, com Adicionar à agenda. Se o seu servidor de WhatsApp ainda não foi atualizado, o diálogo avisa e nada é enviado. Enviar para um celular real ainda não foi testado.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox: Event in the + menu of a WhatsApp chat, and the chat list shows the calendar icon before the event you sent.',
      es: 'Lo mismo en Inbox: Evento en el menú + de un chat de WhatsApp, y la lista de chats muestra el ícono del calendario antes del evento que mandaste.',
      pt: 'O mesmo no Inbox: Evento no menu + de uma conversa do WhatsApp, e a lista de conversas mostra o ícone do calendário antes do evento que você enviou.',
    },
  ],
} satisfies ChangelogEntry;
