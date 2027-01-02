import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-0230-wa-archive-verify',
  date: '2027-01-02',
  title: {
    en: 'Archiving that WhatsApp quietly ignored is sent again',
    es: 'Un archivado que WhatsApp ignoró sin avisar se vuelve a mandar',
    pt: 'Um arquivamento que o WhatsApp ignorou sem avisar é enviado de novo',
  },
  items: [
    {
      product: 'inbox',
      en: 'Some chats archived here never got archived on the phone: WhatsApp accepted the change and dropped it. Now, if the phone doesn\'t confirm within 10 minutes, we send it again in another form, at most twice.',
      es: 'Algunos chats que archivabas acá nunca se archivaban en el teléfono: WhatsApp aceptaba el cambio y lo descartaba. Ahora, si el teléfono no lo confirma en 10 minutos, lo volvemos a mandar de otra forma, como mucho dos veces.',
      pt: 'Algumas conversas arquivadas aqui nunca eram arquivadas no celular: o WhatsApp aceitava a mudança e a descartava. Agora, se o celular não confirmar em 10 minutos, enviamos de novo de outra forma, no máximo duas vezes.',
    },
    {
      product: 'groups',
      en: 'The same in Lines.',
      es: 'Lo mismo en Lines.',
      pt: 'O mesmo no Lines.',
    },
  ],
} satisfies ChangelogEntry;
