import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-0500-crm-email-send-later',
  date: '2026-12-21',
  title: {
    en: 'CRM: send an email later',
    es: 'CRM: enviar un email más tarde',
    pt: 'CRM: enviar um email mais tarde',
  },
  items: [
    {
      product: 'crm',
      en: 'The email composer on a contact, company or deal has a Send option, like in HubSpot: now, tomorrow morning, tomorrow afternoon, Monday morning or a date and time you pick. A scheduled email goes out at that time from your Gmail or Outlook (or from zerosoft), with its copies, signature and tracking. Until then it shows under Scheduled emails on the record, only to you, where you can send it now, change the time or cancel it. If it can\'t go out, it stays there with the reason and you get a notification. A follow-up task counts from the time the email goes out.',
      es: 'El composer de email de un contacto, una empresa o un deal tiene la opción Enviar, como en HubSpot: ahora, mañana a la mañana, mañana a la tarde, el lunes a la mañana o la fecha y hora que elijas. Un email programado sale a esa hora desde tu Gmail u Outlook (o desde zerosoft), con sus copias, firma y tracking. Hasta entonces aparece en Emails programados de la ficha, solo para vos, donde podés mandarlo ya, cambiarle la hora o cancelarlo. Si no puede salir, queda ahí con el motivo y te llega un aviso. La tarea de seguimiento cuenta desde la hora en que sale el email.',
      pt: 'O compositor de email de um contato, uma empresa ou um negócio tem a opção Enviar, como no HubSpot: agora, amanhã de manhã, amanhã à tarde, segunda de manhã ou a data e hora que você escolher. Um email agendado sai nesse horário pelo seu Gmail ou Outlook (ou pelo zerosoft), com cópias, assinatura e rastreamento. Até lá ele aparece em Emails agendados no registro, só para você, onde dá para enviar agora, mudar o horário ou cancelar. Se não puder sair, fica ali com o motivo e você recebe um aviso. A tarefa de acompanhamento conta a partir do horário em que o email sai.',
    },
  ],
} satisfies ChangelogEntry;
