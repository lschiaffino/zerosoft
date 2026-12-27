import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-crm-preview-send-later',
  date: '2026-12-26',
  title: {
    en: 'CRM: schedule an email from the side preview',
    es: 'CRM: programá un email desde la vista previa',
    pt: 'CRM: agende um email pela pré-visualização',
  },
  items: [
    {
      product: 'crm',
      en: 'The quick email of the side preview can now be sent later: tomorrow morning, tomorrow afternoon, Monday morning or a date and time you pick. It waits in the scheduled emails of the record, where you can send it now, change the time or cancel it.',
      es: 'El email rápido de la vista previa ahora se puede mandar más tarde: mañana a la mañana, mañana a la tarde, el lunes a la mañana o en la fecha y hora que elijas. Queda en los emails programados del registro, donde lo mandás ya, le cambiás la hora o lo cancelás.',
      pt: 'O email rápido da pré-visualização agora pode ser enviado mais tarde: amanhã de manhã, amanhã à tarde, segunda de manhã ou na data e hora que você escolher. Ele fica nos emails agendados do registro, onde você envia agora, muda o horário ou cancela.',
    },
  ],
} satisfies ChangelogEntry;
