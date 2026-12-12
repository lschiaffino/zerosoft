import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-1930-inbox-scheduled-reply-mode',
  date: '2026-12-12',
  title: {
    en: 'Inbox: scheduled replies remember who they go to',
    es: 'Inbox: las respuestas programadas recuerdan a quién van',
    pt: 'Inbox: respostas agendadas lembram para quem vão',
  },
  items: [
    {
      product: 'inbox',
      en: 'If you switch a reply to go only to the sender and then schedule it with Later, it now goes out only to the sender. Before, scheduled replies always went to everyone on the last email. The schedule dialog tells you when a reply goes only to the sender, and editing a scheduled reply keeps that choice.',
      es: 'Si pasás una respuesta a solo quien escribió y la programás con Más tarde, ahora sale solo a quien escribió. Antes las respuestas programadas iban siempre a todos los del último correo. El diálogo de programar avisa cuando una respuesta va solo a quien escribió, y editar una respuesta programada conserva esa elección.',
      pt: 'Se você passa uma resposta para só quem escreveu e a agenda com Mais tarde, agora ela sai só para quem escreveu. Antes as respostas agendadas iam sempre para todos do último e-mail. O diálogo de agendar avisa quando uma resposta vai só para quem escreveu, e editar uma resposta agendada mantém essa escolha.',
    },
  ],
} satisfies ChangelogEntry;
