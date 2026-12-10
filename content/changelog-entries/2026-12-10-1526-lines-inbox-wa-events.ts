import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-1526-lines-inbox-wa-events',
  date: '2026-12-10',
  title: {
    en: 'Lines and Inbox: WhatsApp events show up in the chat',
    es: 'Lines e Inbox: los eventos de WhatsApp se ven en el chat',
    pt: 'Lines e Inbox: os eventos do WhatsApp aparecem na conversa',
  },
  items: [
    {
      product: 'groups',
      en: 'An event created on WhatsApp (Attach, then Event on the phone) used to be left out of the chat. Now it shows as a card, like WhatsApp Web: the name, when in your time zone, where (with a link to the map), the call link and the description. An event that arrives canceled is struck through. Add to calendar downloads it as an .ics file for Google Calendar, Outlook or Apple Calendar. A reply to an event quotes it with the calendar icon. Who is going and changes made after sending still show only on the phone.',
      es: 'Un evento creado en WhatsApp (Adjuntar y Evento en el teléfono) no aparecía en el chat. Ahora se ve como una tarjeta, como en WhatsApp Web: el nombre, cuándo en tu zona horaria, dónde (con un link al mapa), el link de la llamada y la descripción. Un evento que llega cancelado se ve tachado. Agregar al calendario lo baja como archivo .ics para Google Calendar, Outlook o Calendario de Apple. Una respuesta a un evento lo cita con el ícono del calendario. Quién va y los cambios hechos después de mandarlo todavía se ven solo en el teléfono.',
      pt: 'Um evento criado no WhatsApp (Anexar e Evento no celular) não aparecia na conversa. Agora aparece como um cartão, como no WhatsApp Web: o nome, quando no seu fuso horário, onde (com um link para o mapa), o link da chamada e a descrição. Um evento que chega cancelado aparece riscado. Adicionar à agenda baixa o evento como arquivo .ics para Google Agenda, Outlook ou Calendário da Apple. Uma resposta a um evento o cita com o ícone do calendário. Quem vai e as mudanças feitas depois do envio ainda aparecem só no celular.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox: WhatsApp events show as a card in the chat, with Add to calendar, and the chat list shows the calendar icon before the event name.',
      es: 'Lo mismo en Inbox: los eventos de WhatsApp se ven como una tarjeta en el chat, con Agregar al calendario, y la lista de chats muestra el ícono del calendario antes del nombre del evento.',
      pt: 'O mesmo no Inbox: os eventos do WhatsApp aparecem como um cartão na conversa, com Adicionar à agenda, e a lista de conversas mostra o ícone do calendário antes do nome do evento.',
    },
  ],
} satisfies ChangelogEntry;
