import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-1401-pulse-internal-default',
  date: '2026-12-10',
  title: {
    en: 'Pulse: leave out internal people in new insights by default',
    es: 'Pulse: dejá afuera a la gente interna en los insights nuevos',
    pt: 'Pulse: deixe de fora as pessoas internas nos insights novos',
  },
  items: [
    {
      product: 'pulse',
      en: 'In the project settings, under internal and test people, a new checkbox turns on "Filter out internal and test people" in every new insight, like PostHog\'s "Enable this filter on all new insights". Saved insights keep their own setting, and each new insight can still turn it off.',
      es: 'En los ajustes del proyecto, en gente interna y de prueba, una casilla nueva prende "Sacar gente interna y de prueba" en cada insight nuevo, como "Enable this filter on all new insights" de PostHog. Los insights guardados mantienen su propia casilla, y cada insight nuevo la puede apagar.',
      pt: 'Nos ajustes do projeto, em pessoas internas e de teste, uma caixa nova liga "Tirar pessoas internas e de teste" em cada insight novo, como o "Enable this filter on all new insights" do PostHog. Os insights salvos mantêm a própria caixa, e cada insight novo pode desligá-la.',
    },
  ],
} satisfies ChangelogEntry;
