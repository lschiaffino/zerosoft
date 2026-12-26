import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-1318-crm-meeting-invite',
  date: '2026-12-19',
  title: {
    en: 'CRM: schedule a meeting from the record and send the calendar invitation',
    es: 'CRM: agendá una reunión desde la ficha y mandá la invitación de calendario',
    pt: 'CRM: agende uma reunião pela página do registro e envie o convite de calendário',
  },
  items: [
    {
      product: 'crm',
      en: 'When you create a meeting on a contact, company or deal, tick Send a calendar invitation: the contact is already in Guests and you can add more emails. Each guest gets the invitation to add to their calendar and you get a copy. If you change the time or the title, the update goes out; removing a guest or deleting a meeting that has not happened sends the cancellation. The meeting card shows who was invited.',
      es: 'Cuando creás una reunión en un contacto, una empresa o un deal, tildá Mandar invitación de calendario: el contacto ya está en Invitados y podés sumar más emails. Cada invitado recibe la invitación para sumar a su calendario y a vos te llega una copia. Si cambiás el horario o el título, sale la actualización; sacar a un invitado o borrar una reunión que no pasó manda la cancelación. La tarjeta de la reunión muestra a quién se invitó.',
      pt: 'Quando você cria uma reunião num contato, numa empresa ou num negócio, marque Enviar convite de calendário: o contato já está em Convidados e você pode adicionar mais e-mails. Cada convidado recebe o convite para adicionar à agenda e você recebe uma cópia. Se mudar o horário ou o título, a atualização é enviada; tirar um convidado ou excluir uma reunião que não aconteceu envia o cancelamento. O cartão da reunião mostra quem foi convidado.',
    },
  ],
} satisfies ChangelogEntry;
