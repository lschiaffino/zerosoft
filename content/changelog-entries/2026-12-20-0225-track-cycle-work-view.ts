import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-0225-track-cycle-work-view',
  date: '2026-12-20',
  title: {
    en: 'Track: a cycle opens as the list you work from',
    es: 'Track: un cycle se abre como la lista con la que trabajás',
    pt: 'Track: um cycle abre como a lista com a qual você trabalha',
  },
  items: [
    {
      product: 'track',
      en: 'Opening a cycle now shows its issues, as in Linear, with the same list as a team: filters, Display, board, keyboard shortcuts and multi-select. An issue created there joins that cycle, and a new issue created anywhere else no longer joins the current cycle on its own (it used to, and that inflated the scope of the cycle). The top of the page shows the dates, the days left and how much is done, and it follows your changes. The burn-up, scope, velocity and capacity moved to a Progress tab, which also shows how many issues each person has in the cycle and how many are done. Arrows go to the previous and next cycle, and the current cycle in a team header is now a link to it.',
      es: 'Al abrir un cycle ahora se ven sus issues, como en Linear, con la misma lista que un team: filtros, Display, tablero, atajos de teclado y selección múltiple. Un issue creado ahí queda en ese cycle, y un issue nuevo creado en cualquier otro lado ya no entra solo al cycle en curso (antes entraba, y eso inflaba el alcance del cycle). Arriba están las fechas, los días que quedan y cuánto está hecho, y se actualiza con tus cambios. El burn-up, el alcance, la velocidad y la capacidad pasaron a la pestaña Avance, que también muestra cuántos issues tiene cada persona en el cycle y cuántos terminó. Las flechas llevan al cycle anterior y al siguiente, y el cycle en curso del encabezado de un team ahora es un link a él.',
      pt: 'Ao abrir um cycle agora aparecem os issues dele, como no Linear, com a mesma lista de um team: filtros, Display, quadro, atalhos de teclado e seleção múltipla. Um issue criado ali entra nesse cycle, e um issue novo criado em qualquer outro lugar já não entra sozinho no cycle em andamento (antes entrava, e isso inflava o escopo do cycle). No topo ficam as datas, os dias que faltam e quanto está concluído, e isso acompanha as suas mudanças. O burn-up, o escopo, a velocidade e a capacidade foram para a aba Progresso, que também mostra quantos issues cada pessoa tem no cycle e quantos concluiu. As setas levam ao cycle anterior e ao próximo, e o cycle em andamento no cabeçalho de um team agora é um link para ele.',
    },
  ],
} satisfies ChangelogEntry;
