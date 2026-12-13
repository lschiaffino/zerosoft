import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-0634-lines-inbox-event-edit-send',
  date: '2026-12-13',
  title: {
    en: 'Lines and Inbox: edit or cancel a WhatsApp event you sent',
    es: 'Lines e Inbox: editar o cancelar un evento de WhatsApp que mandaste',
    pt: 'Lines e Inbox: editar ou cancelar um evento do WhatsApp que você enviou',
  },
  items: [
    {
      product: 'groups',
      en: 'A WhatsApp event the line sent, from Lines or from the phone, now has Edit event on its card. Change the name, description, time or place and save, or cancel the event after a confirmation, like on the phone. The card updates at once and everyone in the chat gets the change on WhatsApp. It works on lines connected by QR once our WhatsApp server is updated; until then the dialog says to change it from the phone. Not tried with a real phone yet.',
      es: 'Un evento de WhatsApp que mandó la línea, desde Lines o desde el teléfono, ahora tiene Editar evento en su tarjeta. Cambiá el nombre, la descripción, la hora o el lugar y guardá, o cancelá el evento después de confirmar, como en el teléfono. La tarjeta se actualiza al instante y todos en el chat reciben el cambio en WhatsApp. Anda en las líneas conectadas por QR cuando nuestro servidor de WhatsApp esté actualizado; hasta entonces el diálogo avisa que se cambia desde el teléfono. Todavía no está probado con un teléfono real.',
      pt: 'Um evento do WhatsApp que a linha enviou, pelo Lines ou pelo celular, agora tem Editar evento no cartão. Mude o nome, a descrição, o horário ou o local e salve, ou cancele o evento depois de confirmar, como no celular. O cartão se atualiza na hora e todos na conversa recebem a mudança no WhatsApp. Funciona nas linhas conectadas por QR quando o nosso servidor de WhatsApp estiver atualizado; até lá o diálogo avisa que é preciso mudar pelo celular. Ainda não foi testado com um celular real.',
    },
    {
      product: 'inbox',
      en: 'The same in the WhatsApp chats of Inbox, for the events you sent.',
      es: 'Lo mismo en los chats de WhatsApp de Inbox, para los eventos que mandaste.',
      pt: 'O mesmo nas conversas do WhatsApp do Inbox, para os eventos que você enviou.',
    },
  ],
} satisfies ChangelogEntry;
