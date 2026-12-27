import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-2300-crew-coordinator',
  date: '2026-12-25',
  title: {
    en: 'Crew: split a big request into parallel tasks',
    es: 'Crew: repartí un pedido grande en tareas en paralelo',
    pt: 'Crew: divida um pedido grande em tarefas em paralelo',
  },
  items: [
    {
      product: 'crew',
      en: 'In a new task, "Split into tasks" asks a coordinator to read your request and the repository file list and propose 2 to 6 parts that can be done at the same time. Edit, remove or add parts, then start them: each one runs as its own task, on its own branch and VM, with the same agent and model, and opens its own pull request. Every part shows the whole group and how many are done.',
      es: 'En una tarea nueva, "Repartir en varias tareas" le pide a un coordinador que lea tu pedido y la lista de archivos del repositorio y proponga de 2 a 6 partes que se pueden hacer a la vez. Editá, quitá o sumá partes y arrancalas: cada una corre como su propia tarea, en su rama y su VM, con el mismo agente y modelo, y abre su propio pull request. Cada parte muestra el grupo entero y cuántas terminaron.',
      pt: 'Numa tarefa nova, "Dividir em várias tarefas" pede a um coordenador que leia seu pedido e a lista de arquivos do repositório e proponha de 2 a 6 partes que dá para fazer ao mesmo tempo. Edite, remova ou adicione partes e comece: cada uma roda como uma tarefa própria, no seu branch e na sua VM, com o mesmo agente e modelo, e abre seu próprio pull request. Cada parte mostra o grupo inteiro e quantas terminaram.',
    },
  ],
} satisfies ChangelogEntry;
