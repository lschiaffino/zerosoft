import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-0653-track-pulse-popular',
  date: '2026-12-05',
  title: {
    en: 'Track: Popular updates, and reactions right in the feed',
    es: 'Track: updates populares y reacciones desde el feed',
    pt: 'Track: updates populares e reações direto no feed',
  },
  items: [
    {
      product: 'track',
      en: 'Track › Updates has a Popular tab, like Linear Pulse: project updates from the last 30 days with reactions or comments, the most discussed first. The All tab is now called Recent. Project updates in the feed show their reactions, and you can add or remove one without opening the project.',
      es: 'Track › Updates tiene una pestaña Populares, como el Pulse de Linear: los updates de proyectos de los últimos 30 días con reacciones o comentarios, los más comentados primero. La pestaña Todos ahora se llama Recientes. Los updates de proyectos en el feed muestran sus reacciones, y podés poner o sacar una sin abrir el proyecto.',
      pt: 'Track › Updates tem uma aba Populares, como o Pulse do Linear: os updates de projetos dos últimos 30 dias com reações ou comentários, os mais comentados primeiro. A aba Todos agora se chama Recentes. Os updates de projetos no feed mostram suas reações, e você pode adicionar ou tirar uma sem abrir o projeto.',
    },
  ],
} satisfies ChangelogEntry;
