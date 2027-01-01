import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-1900-crew-diff-context',
  date: '2027-01-01',
  title: {
    en: 'Crew: see the unchanged lines around a change in the diff',
    es: 'Crew: mirá las líneas sin cambios alrededor de un cambio en el diff',
    pt: 'Crew: veja as linhas sem mudanças ao redor de uma alteração no diff',
  },
  items: [
    {
      product: 'crew',
      en: 'The diff in Changes used to show only three lines around each change. Now the bar between two changes, and the ones at the start and end of a file, have buttons that show 20 more unchanged lines above or below, or all of them when only a few are left. In a task the lines come from the base commit, read with your GitHub account; in a workspace they come from its machine. Only the person who made the task sees the buttons. Those lines are for reading: notes still go on the changed part.',
      es: 'El diff de Cambios mostraba solo tres líneas alrededor de cada cambio. Ahora la barra entre dos cambios, y las del principio y el final de un archivo, tienen botones que muestran 20 líneas más sin cambios arriba o abajo, o todas cuando quedan pocas. En una tarea las líneas salen del commit base, leídas con tu cuenta de GitHub; en un workspace, de su máquina. Los botones los ve solo quien creó la tarea. Esas líneas son para leer: las notas siguen yendo sobre la parte que cambió.',
      pt: 'O diff de Alterações mostrava só três linhas ao redor de cada mudança. Agora a barra entre duas mudanças, e as do começo e do fim de um arquivo, têm botões que mostram mais 20 linhas sem mudanças acima ou abaixo, ou todas quando sobram poucas. Numa tarefa as linhas vêm do commit base, lidas com a sua conta do GitHub; num workspace, da máquina dele. Só quem criou a tarefa vê os botões. Essas linhas são para ler: as notas continuam indo na parte que mudou.',
    },
  ],
} satisfies ChangelogEntry;
