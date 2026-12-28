import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-0050-crm-task-status',
  date: '2026-12-06',
  title: {
    en: 'CRM: task status between open and done',
    es: 'CRM: estado de la tarea entre abierta y hecha',
    pt: 'CRM: status da tarefa entre aberta e concluída',
  },
  items: [
    {
      product: 'crm',
      en: 'Tasks have a status, as in HubSpot: Not started, In progress, Waiting, Deferred or Completed. Change it from the task list (one row or several at once), the task page, the record timeline and the work queue. The task list filters and sorts by status, and a saved view keeps that filter. The check still completes a task in one click. Importing from HubSpot and the HubSpot sync bring each task with its status, and the API reads, filters and sets it.',
      es: 'Las tareas tienen estado, como en HubSpot: No empezada, En curso, Esperando, Postergada o Hecha. Se cambia desde la lista de tareas (de a una fila o varias juntas), la ficha de la tarea, el timeline del registro y la cola de trabajo. La lista filtra y ordena por estado, y una vista guardada conserva ese filtro. El check sigue completando la tarea en un clic. La importación de HubSpot y la sincronización con HubSpot traen cada tarea con su estado, y la API lo lee, lo filtra y lo cambia.',
      pt: 'As tarefas têm status, como no HubSpot: Não iniciada, Em andamento, Aguardando, Adiada ou Concluída. Ele muda pela lista de tarefas (uma linha ou várias de uma vez), pela página da tarefa, pela linha do tempo do registro e pela fila de trabalho. A lista filtra e ordena por status, e uma visualização salva mantém esse filtro. O check continua concluindo a tarefa em um clique. A importação do HubSpot e a sincronização com o HubSpot trazem cada tarefa com seu status, e a API lê, filtra e altera o status.',
    },
  ],
} satisfies ChangelogEntry;
