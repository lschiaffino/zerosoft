import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-0640-crew-last-round',
  date: '2026-12-31',
  title: {
    en: 'Crew: see only what the last follow-up changed',
    es: 'Crew: mirá solo lo que cambió el último seguimiento',
    pt: 'Crew: veja só o que o último acompanhamento mudou',
  },
  items: [
    {
      product: 'crew',
      en: 'After a follow-up, a task\'s Changes tab lets you switch between all of its changes and the last round. Last round shows only the files that follow-up added or changed, and names the files it put back the way they are on the base branch. It works from the next follow-up you send.',
      es: 'Después de un seguimiento, la pestaña Cambios de una tarea te deja pasar de todos sus cambios a la última ronda. Última ronda muestra solo los archivos que ese seguimiento agregó o cambió, y nombra los que dejó como están en la rama base. Anda desde el próximo seguimiento que mandes.',
      pt: 'Depois de um acompanhamento, a aba Mudanças de uma tarefa deixa você alternar entre todas as mudanças e a última rodada. Última rodada mostra só os arquivos que esse acompanhamento adicionou ou mudou, e lista os que ele deixou como estão no branch base. Funciona a partir do próximo acompanhamento que você enviar.',
    },
  ],
} satisfies ChangelogEntry;
