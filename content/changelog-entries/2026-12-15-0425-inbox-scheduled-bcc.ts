import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-0425-inbox-scheduled-bcc',
  date: '2026-12-15',
  title: {
    en: 'Inbox: scheduled replies keep who is in Bcc',
    es: 'Inbox: las respuestas programadas conservan quién va en Cco',
    pt: 'Inbox: respostas agendadas mantêm quem vai em Cco',
  },
  items: [
    {
      product: 'inbox',
      en: 'When you move someone to Bcc in an email reply, you can now also schedule it with Later: it goes out at the chosen time with that person in Bcc, and the scheduled list shows who is in Bcc. Editing the scheduled reply keeps it.',
      es: 'Cuando pasás a alguien a Cco en una respuesta de correo, ahora también podés programarla con Más tarde: sale a la hora elegida con esa persona en Cco, y la lista de programados muestra quién va en Cco. Editar la respuesta programada lo conserva.',
      pt: 'Quando você passa alguém para Cco numa resposta de e-mail, agora também dá para agendar com Mais tarde: ela sai na hora escolhida com essa pessoa em Cco, e a lista de agendados mostra quem vai em Cco. Editar a resposta agendada mantém isso.',
    },
  ],
} satisfies ChangelogEntry;
