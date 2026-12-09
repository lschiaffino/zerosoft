import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-09-1347-people-future-balance',
  date: '2026-12-09',
  title: {
    en: 'People: see how many days off you will have on a future date',
    es: 'People: mirá cuántos días de licencia vas a tener en una fecha futura',
    pt: 'People: veja quantos dias de folga você vai ter numa data futura',
  },
  items: [
    {
      product: 'people',
      en: 'Time off and each profile have a Future balance button. Pick a date up to two years ahead and it shows what each policy will have available that day: the days accrued until then, the year-end carryover cap and approved time off that starts before that date. Pending requests come off what is available. You see it for yourself, and HR and managers for the people they can already see.',
      es: 'Licencias y cada ficha tienen un botón Saldo futuro. Elegís una fecha hasta dos años adelante y muestra lo que cada política va a tener disponible ese día: lo devengado hasta entonces, el tope de arrastre de fin de año y las licencias aprobadas que empiezan antes de esa fecha. Lo pendiente se descuenta de lo disponible. Cada persona lo ve para sí, y HR y los managers para quienes ya ven.',
      pt: 'Folgas e cada perfil têm um botão Saldo futuro. Escolha uma data até dois anos à frente e ele mostra o que cada política vai ter disponível nesse dia: os dias acumulados até lá, o limite de saldo transferido no fim do ano e as folgas aprovadas que começam antes dessa data. O que está pendente sai do disponível. Cada pessoa vê o seu, e o RH e os gestores veem o de quem já podem ver.',
    },
  ],
} satisfies ChangelogEntry;
