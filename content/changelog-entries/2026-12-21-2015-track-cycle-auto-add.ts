import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-2015-track-cycle-auto-add',
  date: '2026-12-21',
  title: {
    en: 'Track: add started and completed issues to the current cycle',
    es: 'Track: agregar al cycle en curso los issues empezados y terminados',
    pt: 'Track: adicionar ao cycle em andamento as issues iniciadas e concluídas',
  },
  items: [
    {
      product: 'track',
      en: 'As in Linear, team settings › Cycles have two options: issues without a cycle that move to a started status, or to a completed one, join the current cycle on their own. They work with or without automatic cycles, and do nothing while no cycle is in progress.',
      es: 'Como en Linear, los ajustes del team › Cycles tienen dos opciones: los issues sin cycle que pasan a un estado empezado, o a uno terminado, entran solos al cycle en curso. Andan con o sin cycles automáticos, y no hacen nada si no hay un cycle en curso.',
      pt: 'Como no Linear, as configurações do time › Cycles têm duas opções: as issues sem cycle que passam a um status iniciado, ou a um concluído, entram sozinhas no cycle em andamento. Funcionam com ou sem cycles automáticos, e não fazem nada se não houver um cycle em andamento.',
    },
  ],
} satisfies ChangelogEntry;
