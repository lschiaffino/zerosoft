import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-09-track-gt-many-teams',
  date: '2026-12-09',
  title: {
    en: 'Track: G T opens the triage of the team you are on',
    es: 'Track: G T abre el triage del team que estás mirando',
    pt: 'Track: G T abre a triagem do time que você está vendo',
  },
  items: [
    {
      product: 'track',
      en: 'In workspaces with more than 100 teams, G T could open the triage of another team. It now opens the triage of the team you are on.',
      es: 'En workspaces con más de 100 teams, G T podía abrir el triage de otro team. Ahora abre el triage del team que estás mirando.',
      pt: 'Em workspaces com mais de 100 times, G T podia abrir a triagem de outro time. Agora abre a triagem do time que você está vendo.',
    },
  ],
} satisfies ChangelogEntry;
