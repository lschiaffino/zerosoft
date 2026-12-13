import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-0049-inbox-bcc-saved',
  date: '2026-12-13',
  title: {
    en: 'Inbox: see who got Bcc on the emails you sent',
    es: 'Inbox: ver a quién fue en Cco en los correos que mandaste',
    pt: 'Inbox: ver quem recebeu em Cco nos e-mails que você enviou',
  },
  items: [
    {
      product: 'inbox',
      en: 'An email you send with Bcc keeps it: in its thread, under To and Cc, a Bcc line shows who got the hidden copy, like the Sent folder in Gmail. Only your copy has it; the people who got the email never see it. Emails you sent from Gmail or Outlook directly show it too once they sync.',
      es: 'Un correo que mandás con Cco lo recuerda: en su hilo, debajo de Para y Cc, una línea Cco muestra quién recibió la copia oculta, como en Enviados de Gmail. Solo está en tu copia; quienes recibieron el correo nunca la ven. Los correos que mandaste desde Gmail u Outlook directo también la muestran cuando se sincronizan.',
      pt: 'Um e-mail que você envia com Cco guarda isso: na conversa, abaixo de Para e Cc, uma linha Cco mostra quem recebeu a cópia oculta, como em Enviados do Gmail. Só a sua cópia tem; quem recebeu o e-mail nunca vê. Os e-mails que você enviou direto do Gmail ou do Outlook também mostram quando sincronizam.',
    },
  ],
} satisfies ChangelogEntry;
