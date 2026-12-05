import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-1345-inbox-invite-card',
  date: '2026-12-05',
  title: {
    en: 'Inbox: answer calendar invitations from the email',
    es: 'Inbox: respondé invitaciones de calendario desde el correo',
    pt: 'Inbox: responda convites de agenda pelo e-mail',
  },
  items: [
    {
      product: 'inbox',
      en: 'An email with a calendar invitation shows a card with the title, day and time, place, who organizes it and the video call link. With the Google Calendar or Outlook you connected in Cal, it marks the events on your calendar that overlap, and Yes, Maybe and No answer in your calendar. The organizer gets your answer.',
      es: 'Un correo con una invitación de calendario muestra una tarjeta con el título, el día y la hora, el lugar, quién la organiza y el link de la videollamada. Con el Google Calendar o el Outlook que conectaste en Cal, marca los eventos de tu calendario que se pisan, y Sí, Quizás y No responden en tu calendario. A quien organiza le llega tu respuesta.',
      pt: 'Um e-mail com um convite de agenda mostra um cartão com o título, o dia e a hora, o local, quem organiza e o link da videochamada. Com o Google Agenda ou o Outlook que você conectou no Cal, ele marca os eventos da sua agenda que coincidem, e Sim, Talvez e Não respondem na sua agenda. Quem organiza recebe sua resposta.',
    },
    {
      product: 'inbox',
      en: 'Without a calendar connected, or when the invitation is not on your calendar yet, the card says so and the .ics file is still there to download.',
      es: 'Sin calendario conectado, o si la invitación todavía no está en tu calendario, la tarjeta lo dice y el archivo .ics sigue ahí para bajar.',
      pt: 'Sem agenda conectada, ou se o convite ainda não está na sua agenda, o cartão avisa e o arquivo .ics continua ali para baixar.',
    },
  ],
} satisfies ChangelogEntry;
