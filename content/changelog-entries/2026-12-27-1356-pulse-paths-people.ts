import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1356-pulse-paths-people',
  date: '2026-12-27',
  title: {
    en: 'Pulse: see who took each step of a path',
    es: 'Pulse: quién hizo cada paso de un camino',
    pt: 'Pulse: quem fez cada etapa de um caminho',
  },
  items: [
    {
      product: 'pulse',
      en: 'In a paths insight, the count next to each step (for example / → /pricing) opens the people whose sessions took it, the ones with the most sessions first. Each row of Most common paths has a People button that does the same for the whole path. From that list you can save them as a cohort or export a CSV. It also works on paths started from a funnel step.',
      es: 'En un insight de caminos, la cantidad al lado de cada paso (por ejemplo / → /pricing) abre las personas cuyas sesiones lo hicieron, primero las que tienen más sesiones. Cada fila de Caminos más comunes tiene un botón Personas que hace lo mismo con el camino entero. Desde esa lista se pueden guardar como cohorte o exportar a CSV. También funciona en los caminos que se abren desde un paso de un embudo.',
      pt: 'Em um insight de caminhos, a quantidade ao lado de cada etapa (por exemplo / → /pricing) abre as pessoas cujas sessões a fizeram, primeiro as que têm mais sessões. Cada linha de Caminhos mais comuns tem um botão Pessoas que faz o mesmo com o caminho inteiro. Dessa lista dá para salvá-las como coorte ou exportar um CSV. Também funciona nos caminhos abertos a partir de uma etapa de um funil.',
    },
  ],
} satisfies ChangelogEntry;
