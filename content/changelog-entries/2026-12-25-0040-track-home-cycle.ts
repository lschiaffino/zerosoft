import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-0040-track-home-cycle',
  date: '2026-12-25',
  title: {
    en: 'Track: open on the current cycle',
    es: 'Track: abrir en el cycle en curso',
    pt: 'Track: abrir no cycle em andamento',
  },
  items: [
    {
      product: 'track',
      en: 'Track settings › Preferences › Home view has a new option, Current cycle, as in Linear: entering Track takes you straight to the cycle in progress of your first team that has one. If no team has a cycle running, it opens the list of cycles.',
      es: 'Ajustes de Track › Preferencias › Vista de inicio tiene una opción nueva, Cycle en curso, como en Linear: al entrar a Track vas directo al cycle en curso del primer team que tenga uno. Si ningún team tiene un cycle corriendo, abre la lista de cycles.',
      pt: 'Ajustes do Track › Preferências › Visualização inicial tem uma opção nova, Cycle em andamento, como no Linear: ao entrar no Track você vai direto para o cycle em andamento do primeiro team que tiver um. Se nenhum team tiver um cycle rodando, abre a lista de cycles.',
    },
  ],
} satisfies ChangelogEntry;
