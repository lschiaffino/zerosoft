import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-0112-inbox-scheduled-reply-sender',
  date: '2026-12-13',
  title: {
    en: 'Inbox: a scheduled reply keeps "only to the sender"',
    es: 'Inbox: una respuesta programada recuerda "solo a quien escribió"',
    pt: 'Inbox: uma resposta agendada mantém "só para quem escreveu"',
  },
  items: [
    {
      product: 'inbox',
      en: 'If you switch a reply to the sender only and then schedule it with Later, it goes out to the sender only at the time you picked, instead of to everyone on the email. The scheduled list marks it with "Only to the sender", and editing its text keeps that choice. Works with Gmail and Outlook accounts.',
      es: 'Si pasás una respuesta a solo quien escribió y la programás con Más tarde, sale solo a esa persona a la hora que elegiste, en lugar de a todos los del correo. La lista de programados la marca con "Solo a quien escribió", y editar su texto mantiene esa elección. Anda con cuentas de Gmail y de Outlook.',
      pt: 'Se você passa uma resposta para só quem escreveu e a agenda com Mais tarde, ela sai só para essa pessoa na hora escolhida, em vez de para todos do e-mail. A lista de agendados a marca com "Só para quem escreveu", e editar o texto mantém essa escolha. Funciona com contas do Gmail e do Outlook.',
    },
  ],
} satisfies ChangelogEntry;
