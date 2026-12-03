import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-notify-retry-crm-ops',
  date: '2026-11-30',
  title: {
    en: 'CRM, Hiring and Robots: notification emails that could not be sent are retried',
    es: 'CRM, Hiring y Robots: los emails de avisos que no se pudieron mandar se reintentan',
    pt: 'CRM, Hiring e Robots: os e-mails de avisos que não puderam ser enviados são reenviados',
  },
  items: [
    {
      product: 'crm',
      en: 'A task reminder whose email could not be sent because the email service was slow or down is emailed again on the next minute, without a second notice in the app. The daily task email is retried later the same day, and only counts as sent when it went out.',
      es: 'Un recordatorio de tarea cuyo email no se pudo mandar porque el servicio de email estaba lento o caído se vuelve a mandar en el minuto siguiente, sin un segundo aviso en la app. El email diario de tareas se reintenta más tarde el mismo día, y solo cuenta como enviado si salió.',
      pt: 'Um lembrete de tarefa cujo e-mail não pôde ser enviado porque o serviço de e-mail estava lento ou fora do ar é enviado de novo no minuto seguinte, sem um segundo aviso no app. O e-mail diário de tarefas é reenviado mais tarde no mesmo dia, e só conta como enviado se saiu.',
    },
    {
      product: 'hiring',
      en: 'Scorecard reminder emails that could not be sent are retried, without repeating the notice in the app.',
      es: 'Los emails de recordatorio de scorecard que no se pudieron mandar se reintentan, sin repetir el aviso en la app.',
      pt: 'Os e-mails de lembrete de scorecard que não puderam ser enviados são reenviados, sem repetir o aviso no app.',
    },
    {
      product: 'robots',
      en: 'If the email about a failed robot could not be sent, the next failure emails you again. The email about a robot that was paused is retried every few minutes while it stays paused. The change email only counts the emails that went out.',
      es: 'Si el email de un robot que falló no se pudo mandar, la próxima falla te vuelve a avisar. El email de un robot que se pausó se reintenta cada pocos minutos mientras siga en pausa. El email de cambios solo cuenta los emails que salieron.',
      pt: 'Se o e-mail de um robô que falhou não pôde ser enviado, a próxima falha avisa de novo. O e-mail de um robô que foi pausado é reenviado a cada poucos minutos enquanto ele continuar pausado. O e-mail de mudanças só conta os e-mails que saíram.',
    },
    {
      product: 'platform',
      en: 'Emails for apps that are now available to people on the waiting list are retried when the email service was slow or down. Status alerts that could not be sent are retried in order, without sending the same alert twice.',
      es: 'Los emails de apps que ya se pueden usar, para quienes estaban en la lista de espera, se reintentan si el servicio de email estaba lento o caído. Las alertas de estado que no se pudieron mandar se reintentan en orden, sin mandar la misma alerta dos veces.',
      pt: 'Os e-mails de apps que já podem ser usados, para quem estava na lista de espera, são reenviados se o serviço de e-mail estava lento ou fora do ar. Os alertas de status que não puderam ser enviados são reenviados em ordem, sem enviar o mesmo alerta duas vezes.',
    },
  ],
} satisfies ChangelogEntry;
