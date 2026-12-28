import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-0532-share-availability',
  date: '2026-12-07',
  title: {
    en: 'Lines and Inbox: share your availability in a message',
    es: 'Lines e Inbox: compartí tu disponibilidad en un mensaje',
    pt: 'Lines e Inbox: compartilhe sua disponibilidade numa mensagem',
  },
  items: [
    {
      product: 'inbox',
      en: 'Share availability, in the + menu of a WhatsApp chat, next to the reply field of an email, or with /availability: pick free times from your next working days (9:00 to 18:00, without what is busy in the calendars you connected in Cal and your Cal bookings), see the text, and Insert puts it in the field with your time zone. Nothing is sent until you send it.',
      es: 'Compartir disponibilidad, en el menú + de un chat de WhatsApp, al lado del campo de respuesta de un correo o con /disponibilidad: elegí horarios libres de tus próximos días hábiles (de 9 a 18, sin lo ocupado en los calendarios que conectaste en Cal ni tus reservas de Cal), mirá el texto, e Insertar lo pone en el campo con tu zona horaria. No sale nada hasta que lo mandás.',
      pt: 'Compartilhar disponibilidade, no menu + de uma conversa do WhatsApp, ao lado do campo de resposta de um e-mail ou com /disponibilidade: escolha horários livres dos seus próximos dias úteis (das 9 às 18, sem o que está ocupado nas agendas que você conectou no Cal nem suas reservas do Cal), veja o texto, e Inserir coloca no campo com o seu fuso horário. Nada sai até você enviar.',
    },
    {
      product: 'groups',
      en: 'The same in Lines, from the + menu of any chat or with /availability: your own calendar, for setting up a call with a customer without leaving the chat.',
      es: 'Lo mismo en Lines, desde el menú + de cualquier chat o con /disponibilidad: tu propio calendario, para armar una llamada con un cliente sin salir del chat.',
      pt: 'O mesmo no Lines, pelo menu + de qualquer conversa ou com /disponibilidade: a sua própria agenda, para marcar uma ligação com um cliente sem sair da conversa.',
    },
  ],
} satisfies ChangelogEntry;
