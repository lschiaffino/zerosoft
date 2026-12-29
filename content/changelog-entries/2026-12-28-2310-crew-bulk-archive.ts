import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-2310-crew-bulk-archive',
  date: '2026-12-28',
  title: {
    en: 'Crew: archive several tasks at once, with Undo',
    es: 'Crew: archivá varias tareas a la vez, con Deshacer',
    pt: 'Crew: arquive várias tarefas de uma vez, com Desfazer',
  },
  items: [
    {
      product: 'crew',
      en: 'Your finished tasks have a checkbox at the start of their row. Tick a few (Shift-click picks everything in between, or select them all) and archive them together; under Archived, the same unarchives them. Every archive, from the list or the row button, shows a notice with Undo for a few seconds. Esc clears the selection. Tasks that are still running, or that a teammate shared with you, can\'t be picked.',
      es: 'Tus tareas terminadas tienen una casilla al principio de la fila. Marcá varias (Shift + clic elige todas las del medio, o elegilas todas) y archivalas juntas; en Archivadas, lo mismo las desarchiva. Cada archivado, desde la lista o el botón de la fila, muestra un aviso con Deshacer unos segundos. Esc suelta la selección. Las tareas que todavía corren, o que te compartió alguien del equipo, no se pueden elegir.',
      pt: 'Suas tarefas terminadas têm uma caixa no começo da linha. Marque várias (Shift + clique seleciona todas no meio, ou selecione todas) e arquive juntas; em Arquivadas, o mesmo as desarquiva. Cada arquivamento, pela lista ou pelo botão da linha, mostra um aviso com Desfazer por alguns segundos. Esc limpa a seleção. Tarefas que ainda estão rodando, ou que alguém da equipe compartilhou com você, não podem ser selecionadas.',
    },
  ],
} satisfies ChangelogEntry;
