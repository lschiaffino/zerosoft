import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-notify-retry-lines-docs',
  date: '2026-11-30',
  title: {
    en: 'Lines, Talk, Notes and Docs: reminder emails that could not be sent are retried',
    es: 'Lines, Talk, Notes y Docs: los emails de avisos que no se pudieron mandar se reintentan',
    pt: 'Lines, Talk, Notes e Docs: os e-mails de avisos que não puderam ser enviados são reenviados',
  },
  items: [
    {
      product: 'groups',
      en: 'If the email for a task reminder or an SLA breach could not be sent because the email service was slow or down, it goes out on the next minute. The notice in the app is not repeated, and people who already got the email do not get it twice.',
      es: 'Si el email de un recordatorio de tarea o de un SLA vencido no se pudo mandar porque el servicio de email estaba lento o caído, sale en el minuto siguiente. El aviso en la app no se repite, y a quien ya le llegó el email no le llega dos veces.',
      pt: 'Se o e-mail de um lembrete de tarefa ou de um SLA vencido não pôde ser enviado porque o serviço de e-mail estava lento ou fora do ar, ele sai no minuto seguinte. O aviso no app não se repete, e quem já recebeu o e-mail não o recebe duas vezes.',
    },
    {
      product: 'talk',
      en: 'Emails for mentions and direct messages that could not be sent go back to the queue and are retried, instead of being dropped.',
      es: 'Los emails de menciones y mensajes directos que no se pudieron mandar vuelven a la cola y se reintentan, en vez de perderse.',
      pt: 'Os e-mails de menções e mensagens diretas que não puderam ser enviados voltam para a fila e são reenviados, em vez de se perderem.',
    },
    {
      product: 'notes',
      en: 'A note reminder whose email could not be sent is emailed again on the next minute, without a second notice in the app.',
      es: 'Un recordatorio de nota cuyo email no se pudo mandar se vuelve a mandar en el minuto siguiente, sin un segundo aviso en la app.',
      pt: 'Um lembrete de nota cujo e-mail não pôde ser enviado é enviado de novo no minuto seguinte, sem um segundo aviso no app.',
    },
    {
      product: 'docs',
      en: 'Date mention reminders and expired verification emails that could not be sent are retried. A reminder that was moved or a page that was verified again in the meantime is not emailed.',
      es: 'Los recordatorios de menciones de fecha y los emails de verificación vencida que no se pudieron mandar se reintentan. Si mientras tanto el recordatorio se movió o la página se volvió a verificar, no sale.',
      pt: 'Os lembretes de menções de data e os e-mails de verificação vencida que não puderam ser enviados são reenviados. Se nesse meio-tempo o lembrete mudou ou a página foi verificada de novo, ele não sai.',
    },
  ],
} satisfies ChangelogEntry;
