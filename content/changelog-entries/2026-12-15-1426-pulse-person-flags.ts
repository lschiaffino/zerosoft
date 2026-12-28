import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-1426-pulse-person-flags',
  date: '2026-12-15',
  title: {
    en: 'Pulse: the feature flags of a person',
    es: 'Pulse: los feature flags de una persona',
    pt: 'Pulse: as feature flags de uma pessoa',
  },
  items: [
    {
      product: 'pulse',
      en: 'The page of a person now lists every feature flag of the project with the value it gives them today: on, off, the variant, or disabled. It uses their properties, their cohorts and the distinct_id of their last event, like the flags endpoint. Each flag links to its page.',
      es: 'La página de una persona ahora lista cada feature flag del proyecto con el valor que le da hoy: activado, desactivado, la variante o apagado. Usa sus propiedades, sus cohortes y el distinct_id de su último evento, igual que el endpoint de flags. Cada flag lleva a su página.',
      pt: 'A página de uma pessoa agora lista cada feature flag do projeto com o valor que ela recebe hoje: ativada, desativada, a variante ou desligada. Usa as propriedades, as coortes e o distinct_id do último evento, igual ao endpoint de flags. Cada flag leva à sua página.',
    },
  ],
} satisfies ChangelogEntry;
