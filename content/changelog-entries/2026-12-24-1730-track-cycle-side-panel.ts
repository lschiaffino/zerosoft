import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-1730-track-cycle-side-panel',
  date: '2026-12-24',
  title: {
    en: 'Track: cycle progress next to the list',
    es: 'Track: el avance del cycle al lado de la lista',
    pt: 'Track: o progresso do cycle ao lado da lista',
  },
  items: [
    {
      product: 'track',
      en: 'On a wide screen, a cycle now shows its progress in a panel next to its issues, as in Linear: scope, started and completed, the burn-up chart and what each person has. You can work the list and see how the cycle is going without changing tabs. The button at the top right closes the panel and Track remembers it; See all progress opens the Progress tab with velocity, capacity and past cycles. On smaller screens nothing changes.',
      es: 'En una pantalla ancha, un cycle ahora muestra su avance en un panel al lado de sus issues, como en Linear: alcance, empezados y terminados, el gráfico de burn-up y lo que tiene cada persona. Podés trabajar la lista y ver cómo viene el cycle sin cambiar de pestaña. El botón de arriba a la derecha cierra el panel y Track lo recuerda; Ver todo el avance abre la pestaña Avance con la velocidad, la capacidad y los cycles anteriores. En pantallas más chicas no cambia nada.',
      pt: 'Em uma tela larga, um cycle agora mostra o progresso em um painel ao lado dos issues, como no Linear: escopo, iniciados e concluídos, o gráfico de burn-up e o que cada pessoa tem. Você pode trabalhar a lista e ver como o cycle está indo sem trocar de aba. O botão no canto superior direito fecha o painel e o Track lembra disso; Ver todo o progresso abre a aba Progresso com a velocidade, a capacidade e os cycles anteriores. Em telas menores nada muda.',
    },
  ],
} satisfies ChangelogEntry;
