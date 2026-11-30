import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1300-email-timeout-retries',
  date: '2026-11-29',
  title: {
    en: 'Emails: a slow provider no longer holds things up, and failed ones are retried',
    es: 'Emails: un proveedor lento ya no frena nada, y los que fallan se reintentan',
    pt: 'E-mails: um provedor lento não trava mais nada, e os que falham são reenviados',
  },
  items: [
    {
      product: 'track',
      en: 'If the email service doesn\'t answer within a few seconds, the send is cut off and tried again later instead of waiting. Track notification emails (right away or the daily summary) and the updates summary are retried when a send fails; if the first one went out after all and nothing changed, the retry isn\'t delivered again.',
      es: 'Si el servicio de email no contesta en unos segundos, el envío se corta y se vuelve a intentar después en vez de quedar esperando. Los emails de avisos de Track (al momento o el resumen diario) y el resumen de updates se reintentan cuando un envío falla; si el primero salió igual y no cambió nada, el reintento no vuelve a llegar.',
      pt: 'Se o serviço de e-mail não responder em alguns segundos, o envio é interrompido e tentado de novo depois, em vez de ficar esperando. Os e-mails de avisos do Track (na hora ou o resumo diário) e o resumo de updates são reenviados quando um envio falha; se o primeiro saiu mesmo assim e nada mudou, o reenvio não chega de novo.',
    },
    {
      product: 'sign',
      en: 'When an envelope asks for an email code and the code can\'t be sent, the signing page now says so instead of saying it was sent.',
      es: 'Cuando un sobre pide un código por email y el código no se puede mandar, la página de firma ahora lo dice en vez de decir que se mandó.',
      pt: 'Quando um envelope pede um código por e-mail e o código não pode ser enviado, a página de assinatura agora avisa em vez de dizer que foi enviado.',
    },
  ],
} satisfies ChangelogEntry;
