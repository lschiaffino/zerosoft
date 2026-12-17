import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-2246-crew-diff-notes',
  date: '2026-12-17',
  title: {
    en: 'Crew: notes on diff lines that go back to the agent',
    es: 'Crew: notas en líneas del diff que vuelven al agente',
    pt: 'Crew: notas em linhas do diff que voltam para o agente',
  },
  items: [
    {
      product: 'crew',
      en: 'In the Changes tab of a finished task, the + next to any line opens a note for the agent. Notes stay under their line, and you can edit or delete them. They go out with your next follow-up on the same branch, with the file, the line and the code next to each note, and you can send them without writing anything else. Up to 30 notes per request. Until you send them they are a draft in this browser, and whoever sees a shared task reads the diff without the +.',
      es: 'En la pestaña Cambios de una tarea terminada, el + al lado de cualquier línea abre una nota para el agente. Las notas quedan debajo de su línea y las podés editar o borrar. Salen con tu próximo seguimiento en la misma rama, con el archivo, la línea y el código junto a cada nota, y las podés mandar sin escribir nada más. Hasta 30 notas por pedido. Hasta que las mandás son un borrador en este navegador, y quien ve una tarea compartida lee el diff sin el +.',
      pt: 'Na aba Alterações de uma tarefa terminada, o + ao lado de qualquer linha abre uma nota para o agente. As notas ficam embaixo da linha e dá para editar ou apagar. Elas vão com o seu próximo acompanhamento no mesmo branch, com o arquivo, a linha e o código junto de cada nota, e dá para mandar sem escrever mais nada. Até 30 notas por pedido. Até você mandar, são um rascunho neste navegador, e quem vê uma tarefa compartilhada lê o diff sem o +.',
    },
  ],
} satisfies ChangelogEntry;
