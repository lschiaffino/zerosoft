import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1730-inbox-calendar-split',
  date: '2026-11-29',
  title: {
    en: 'Inbox: a Calendar split for invitations',
    es: 'Inbox: una división Calendario para las invitaciones',
    pt: 'Inbox: uma divisão Calendário para os convites',
  },
  items: [
    {
      product: 'inbox',
      en: 'With a Gmail account connected, Inbox has a Calendar tab next to VIP that lists only the emails carrying a calendar invitation, so they do not get lost among the rest. The invitation file (.ics) shows with the email to download it, also when the sender put it inside the message instead of attaching it.',
      es: 'Con una cuenta de Gmail conectada, Inbox tiene una pestaña Calendario al lado de VIP que lista solo los correos con una invitación de calendario, para que no se pierdan entre los demás. El archivo de la invitación (.ics) aparece con el correo para bajarlo, también cuando quien la mandó la puso dentro del mensaje en vez de adjuntarla.',
      pt: 'Com uma conta do Gmail conectada, o Inbox tem uma aba Calendário ao lado de VIP que lista só os e-mails com um convite de calendário, para que não se percam entre os outros. O arquivo do convite (.ics) aparece com o e-mail para baixar, também quando quem enviou colocou o convite dentro da mensagem em vez de anexá-lo.',
    },
  ],
} satisfies ChangelogEntry;
