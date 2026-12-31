import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-0500-crew-title-emoji',
  date: '2026-12-31',
  title: {
    en: 'Crew: long task titles no longer end in a broken emoji',
    es: 'Crew: los títulos largos de las tareas ya no terminan en un emoji roto',
    pt: 'Crew: títulos longos de tarefas não terminam mais num emoji quebrado',
  },
  items: [
    {
      product: 'crew',
      en: 'When a task title was shortened (from a long request, a Track issue or a GitHub issue) right where an emoji was, the title showed "�" at the end, and so did the pull request. Now the emoji is left out whole. The saved end of the agent\'s output no longer starts with half an emoji either.',
      es: 'Cuando el título de una tarea se recortaba (de un pedido largo, un issue de Track o de GitHub) justo donde había un emoji, el título mostraba "�" al final, y el pull request también. Ahora el emoji queda afuera entero. El final de la salida del agente que se guarda tampoco empieza con medio emoji.',
      pt: 'Quando o título de uma tarefa era cortado (de um pedido longo, uma issue do Track ou do GitHub) bem onde havia um emoji, o título mostrava "�" no final, e o pull request também. Agora o emoji fica de fora inteiro. O final da saída do agente que fica salvo também não começa mais com meio emoji.',
    },
  ],
} satisfies ChangelogEntry;
