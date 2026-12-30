import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-2130-crew-task-nav',
  date: '2026-12-29',
  title: {
    en: 'Crew: go to the previous or next task without leaving the task',
    es: 'Crew: pasá a la tarea anterior o a la siguiente sin salir de la tarea',
    pt: 'Crew: vá para a tarefa anterior ou a próxima sem sair da tarefa',
  },
  items: [
    {
      product: 'crew',
      en: 'When you open a task from the list, its header shows where it sits ("2 of 12") with buttons for the previous and next task. K and J do the same from the keyboard, like in Track. They walk the list as you left it, with its tab and search, and do nothing while you type or with a dialog open.',
      es: 'Cuando abrís una tarea desde la lista, la cabecera muestra en qué lugar está ("2 de 12") con botones para la tarea anterior y la siguiente. K y J hacen lo mismo desde el teclado, como en Track. Recorren la lista como la dejaste, con su pestaña y su búsqueda, y no hacen nada mientras escribís o con un diálogo abierto.',
      pt: 'Quando você abre uma tarefa pela lista, o cabeçalho mostra em que posição ela está ("2 de 12") com botões para a tarefa anterior e a próxima. K e J fazem o mesmo pelo teclado, como no Track. Eles percorrem a lista como você deixou, com a aba e a busca, e não fazem nada enquanto você digita ou com um diálogo aberto.',
    },
  ],
} satisfies ChangelogEntry;
