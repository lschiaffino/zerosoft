import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-notify-retry-send-sign',
  date: '2026-11-30',
  title: {
    en: 'Send and Sign: emails that could not be sent are retried or reported',
    es: 'Send y Sign: los emails que no se pudieron mandar se reintentan o se avisa',
    pt: 'Send e Sign: os e-mails que não puderam ser enviados são reenviados ou avisados',
  },
  items: [
    {
      product: 'send',
      en: 'If the email that someone is reading your document could not be sent because the email service was slow or down, it goes out on the next minute, without a second notice in the app.',
      es: 'Si el email de que alguien está leyendo tu documento no se pudo mandar porque el servicio de email estaba lento o caído, sale en el minuto siguiente, sin un segundo aviso en la app.',
      pt: 'Se o e-mail de que alguém está lendo seu documento não pôde ser enviado porque o serviço de e-mail estava lento ou fora do ar, ele sai no minuto seguinte, sem um segundo aviso no app.',
    },
    {
      product: 'send',
      en: 'When a viewer asks for a new verification code and that email cannot be sent, the code they already had keeps working.',
      es: 'Cuando quien abre el link pide un código de verificación nuevo y ese email no se puede mandar, el código que ya tenía sigue andando.',
      pt: 'Quando quem abre o link pede um código de verificação novo e esse e-mail não pode ser enviado, o código que já tinha continua valendo.',
    },
    {
      product: 'sign',
      en: 'A signing invitation that could not be emailed no longer shows as sent: it is retried, and a reminder you send by hand tells you when no email went out.',
      es: 'Una invitación a firmar que no se pudo mandar por email ya no figura como enviada: se reintenta, y un recordatorio que mandás a mano te avisa si no salió ningún email.',
      pt: 'Um convite para assinar que não pôde ser enviado por e-mail não aparece mais como enviado: ele é reenviado, e um lembrete que você envia manualmente avisa quando nenhum e-mail saiu.',
    },
  ],
} satisfies ChangelogEntry;
