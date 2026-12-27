import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-1230-crm-sequence-bounce-exit',
  date: '2026-12-15',
  title: {
    en: 'CRM: sequences stop when an email bounces',
    es: 'CRM: las secuencias se detienen cuando un email rebota',
    pt: 'CRM: as sequências param quando um email volta',
  },
  items: [
    {
      product: 'crm',
      en: 'When a synced mailbox receives a delivery failure notice for an address that is a contact, that contact leaves its active sequences and the enrollment shows "Email bounced" as the reason. Delay notices and temporary errors do not remove anyone.',
      es: 'Cuando un buzón sincronizado recibe un aviso de entrega fallida para la dirección de un contacto, ese contacto sale de sus secuencias activas y la inscripción muestra "El email rebotó" como motivo. Los avisos de demora y los errores temporales no sacan a nadie.',
      pt: 'Quando uma caixa sincronizada recebe um aviso de falha de entrega para o endereço de um contato, esse contato sai das sequências ativas e a inscrição mostra "O email voltou" como motivo. Avisos de atraso e erros temporários não removem ninguém.',
    },
  ],
} satisfies ChangelogEntry;
