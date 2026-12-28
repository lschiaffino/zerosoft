import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1745-crew-follow-up-revert',
  date: '2026-12-27',
  title: {
    en: 'Crew: a follow-up that undoes everything leaves the task with no changes',
    es: 'Crew: un seguimiento que deshace todo deja la tarea sin cambios',
    pt: 'Crew: um acompanhamento que desfaz tudo deixa a tarefa sem mudanças',
  },
  items: [
    {
      product: 'crew',
      en: 'When you asked the agent in a follow-up to undo its changes and it did, the Changes tab kept showing the earlier diff, the next follow-up put the undone files back, and the pull request could still include them. Now the task shows no changes and there is nothing to open or push. A round that ends before the changes are collected (for example, when the agent fails to install) still keeps the changes of the earlier rounds and their numbers.',
      es: 'Cuando en un seguimiento le pedías al agente que deshiciera sus cambios y lo hacía, la pestaña Cambios seguía mostrando el diff anterior, el seguimiento siguiente volvía a poner los archivos deshechos y el pull request todavía los podía llevar. Ahora la tarea queda sin cambios y no hay nada para abrir ni subir. Una ronda que termina antes de juntar los cambios (por ejemplo, si el agente no se pudo instalar) sigue conservando los cambios de las rondas anteriores y sus números.',
      pt: 'Quando você pedia ao agente, num acompanhamento, que desfizesse as mudanças e ele desfazia, a aba Mudanças continuava mostrando o diff anterior, o acompanhamento seguinte colocava os arquivos desfeitos de volta e o pull request ainda podia levá-los. Agora a tarefa fica sem mudanças e não há nada para abrir nem enviar. Uma rodada que termina antes de juntar as mudanças (por exemplo, se o agente não conseguiu ser instalado) continua mantendo as mudanças das rodadas anteriores e seus números.',
    },
  ],
} satisfies ChangelogEntry;
