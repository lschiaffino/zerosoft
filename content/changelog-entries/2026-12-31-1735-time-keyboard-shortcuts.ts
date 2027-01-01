import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-time-keyboard-shortcuts',
  date: '2026-12-31',
  title: {
    en: 'Time: press ? to see the timesheet keyboard shortcuts',
    es: 'Time: apretá ? para ver los atajos de teclado de la hoja de horas',
    pt: 'Time: aperte ? para ver os atalhos de teclado da folha de horas',
  },
  items: [
    {
      product: 'time',
      en: 'In the timesheet, ? opens the list of keyboard shortcuts, and there is a ? button next to Day and Week that does the same. The week view now has shortcuts too: N adds a row, the arrows go to the previous or next week, and T goes back to this week. Shortcuts no longer fire behind an open dialog.',
      es: 'En la hoja de horas, ? abre la lista de atajos de teclado, y al lado de Día y Semana hay un botón ? que hace lo mismo. La vista Semana ahora también tiene atajos: N agrega una fila, las flechas van a la semana anterior o siguiente, y T vuelve a esta semana. Los atajos ya no actúan detrás de un diálogo abierto.',
      pt: 'Na folha de horas, ? abre a lista de atalhos de teclado, e ao lado de Dia e Semana há um botão ? que faz o mesmo. A visão Semana agora também tem atalhos: N adiciona uma linha, as setas vão para a semana anterior ou seguinte, e T volta para esta semana. Os atalhos não agem mais atrás de um diálogo aberto.',
    },
  ],
} satisfies ChangelogEntry;
