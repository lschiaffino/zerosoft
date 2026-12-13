import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-1440-pulse-person-cohorts',
  date: '2026-12-13',
  title: {
    en: 'Pulse: the cohorts a person is in',
    es: 'Pulse: las cohortes de una persona',
    pt: 'Pulse: as coortes de uma pessoa',
  },
  items: [
    {
      product: 'pulse',
      en: 'The page of a person now lists the cohorts they are in today: static cohorts by their list and dynamic ones by checking the definition when you open the page. Each one links to the cohort.',
      es: 'La página de una persona ahora lista las cohortes en las que está hoy: las estáticas por su lista y las dinámicas revisando la definición al abrir la página. Cada una lleva a la cohorte.',
      pt: 'A página de uma pessoa agora lista as coortes em que ela está hoje: as estáticas pela lista e as dinâmicas verificando a definição ao abrir a página. Cada uma leva à coorte.',
    },
  ],
} satisfies ChangelogEntry;
