import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-1830-track-home-view',
  date: '2026-12-24',
  title: {
    en: 'Track: choose the view Track opens on',
    es: 'Track: elegí en qué vista abre Track',
    pt: 'Track: escolha em que visualização o Track abre',
  },
  items: [
    {
      product: 'track',
      en: 'Track settings › Preferences has a Home view, as in Linear: pick My issues, Inbox or All issues and Track opens there every time you enter it. It is your own choice and does not change anything for the rest of the team. The overview of teams is still in the sidebar, under More. If you do not pick anything, Track keeps opening on the overview.',
      es: 'Ajustes de Track › Preferencias tiene una Vista de inicio, como en Linear: elegí Mis issues, Inbox o Todos los issues y Track abre ahí cada vez que entrás. Es una elección tuya y no le cambia nada al resto del equipo. El resumen de teams sigue en el sidebar, en Más. Si no elegís nada, Track sigue abriendo en el resumen.',
      pt: 'Ajustes do Track › Preferências tem uma Visualização inicial, como no Linear: escolha Meus issues, Inbox ou Todos os issues e o Track abre ali toda vez que você entra. É uma escolha sua e não muda nada para o resto da equipe. A visão geral dos teams continua na barra lateral, em Mais. Se você não escolher nada, o Track continua abrindo na visão geral.',
    },
  ],
} satisfies ChangelogEntry;
