import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-track-project-statuses',
  date: '2026-12-10',
  title: {
    en: 'Track: your own project statuses and a lead team per project',
    es: 'Track: estados de project propios y un team líder por project',
    pt: 'Track: status de project próprios e um time líder por project',
  },
  items: [
    {
      product: 'track',
      en: 'In Settings, Project statuses, a workspace admin can rename, recolor, reorder and archive project statuses and add new ones, like In review. Each status belongs to one of the six categories (Backlog, Planned, In progress, Paused, Completed, Canceled), and progress, health, update reminders and the roadmap keep working by category. A team can have its own set of statuses: projects led by that team use them. Archiving a status moves its projects to another one in the same category.',
      es: 'En Ajustes, Estados de project, un admin del workspace puede renombrar, cambiar el color, reordenar y archivar estados de project y sumar nuevos, como En revisión. Cada estado es de una de las seis categorías (Backlog, Planificado, En curso, Pausado, Completado, Cancelado), y el progreso, la salud, los recordatorios de updates y el roadmap siguen andando por categoría. Un team puede tener sus propios estados: los projects que lidera usan esos. Al archivar un estado, sus projects pasan a otro de la misma categoría.',
      pt: 'Em Configurações, Status de project, um admin do workspace pode renomear, mudar a cor, reordenar e arquivar status de project e adicionar novos, como Em revisão. Cada status pertence a uma das seis categorias (Backlog, Planejado, Em andamento, Pausado, Concluído, Cancelado), e o progresso, a saúde, os lembretes de updates e o roadmap continuam funcionando por categoria. Um time pode ter seus próprios status: os projects que ele lidera usam esses. Ao arquivar um status, seus projects passam para outro da mesma categoria.',
    },
    {
      product: 'track',
      en: 'A project can have a lead team, one of its teams, picked from the project page. The project list filters and groups by lead team, and the status filter lists your own statuses. Importing from Linear keeps the name of each project status.',
      es: 'Un project puede tener un team líder, uno de sus teams, que se elige en la página del project. La lista de projects filtra y agrupa por team líder, y el filtro de estado muestra los estados propios. Al importar de Linear se mantiene el nombre del estado de cada project.',
      pt: 'Um project pode ter um time líder, um dos seus times, escolhido na página do project. A lista de projects filtra e agrupa por time líder, e o filtro de status mostra os status próprios. Ao importar do Linear, o nome do status de cada project é mantido.',
    },
  ],
} satisfies ChangelogEntry;
