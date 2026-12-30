import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-0430-people-celebrations-zone',
  date: '2026-12-30',
  title: {
    en: 'People: birthdays and anniversaries follow your time zone',
    es: 'People: cumpleaños y aniversarios en tu zona horaria',
    pt: 'People: aniversários no seu fuso horário',
  },
  items: [
    {
      product: 'people',
      en: 'The upcoming birthdays and work anniversaries on the People home now count from your own day, in the time zone set in Cal, like who is out. Before, they used the date in UTC: in the evening in the Americas, today’s birthday dropped off the list early, and in Asia yesterday’s stayed until mid-morning.',
      es: 'Los próximos cumpleaños y aniversarios del inicio de People ahora cuentan desde tu día, en la zona horaria de Cal, como quién está fuera. Antes usaban la fecha en UTC: a la noche en América el cumpleaños de hoy se iba de la lista antes de tiempo, y en Asia el de ayer seguía hasta media mañana.',
      pt: 'Os próximos aniversários e aniversários de empresa no início do People agora contam a partir do seu dia, no fuso horário do Cal, como quem está fora. Antes usavam a data em UTC: à noite nas Américas, o aniversário de hoje saía da lista antes da hora, e na Ásia o de ontem ficava até o meio da manhã.',
    },
  ],
} satisfies ChangelogEntry;
