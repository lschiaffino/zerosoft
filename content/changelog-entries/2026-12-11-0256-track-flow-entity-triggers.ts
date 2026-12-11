import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-0256-track-flow-entity-triggers',
  date: '2026-12-11',
  title: {
    en: 'Flow: triggers for Track projects, cycles and initiatives',
    es: 'Flow: disparadores por proyectos, ciclos e iniciativas de Track',
    pt: 'Flow: gatilhos por projetos, ciclos e iniciativas do Track',
  },
  items: [
    {
      product: 'flow',
      en: 'A flow can now start when a Track project is created, updated or changes status, when a cycle is created, updated or completed, and when an initiative is created, updated or changes status. Each run gets the project, cycle or initiative, the fields that changed and, for a status change, the old and new status. A completed cycle also says how many unfinished issues moved and to which cycle. Imports from a file or from Linear do not start flows.',
      es: 'Un flow ahora puede arrancar cuando un proyecto de Track se crea, cambia o cambia de estado, cuando un ciclo se crea, cambia o se completa, y cuando una iniciativa se crea, cambia o cambia de estado. Cada corrida recibe el proyecto, ciclo o iniciativa, los campos que cambiaron y, en un cambio de estado, el estado anterior y el nuevo. Un ciclo completado también dice cuántos issues sin terminar pasaron y a qué ciclo. Los imports desde un archivo o desde Linear no arrancan flows.',
      pt: 'Um flow agora pode começar quando um projeto do Track é criado, alterado ou muda de status, quando um ciclo é criado, alterado ou concluído, e quando uma iniciativa é criada, alterada ou muda de status. Cada execução recebe o projeto, ciclo ou iniciativa, os campos que mudaram e, numa mudança de status, o status anterior e o novo. Um ciclo concluído também informa quantos issues não terminados foram movidos e para qual ciclo. Importações de um arquivo ou do Linear não iniciam flows.',
    },
  ],
} satisfies ChangelogEntry;
