import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-0610-crm-hubspot-tasks-out',
  date: '2026-12-06',
  title: {
    en: 'CRM: tasks and their status go back to HubSpot',
    es: 'CRM: las tareas y su estado vuelven a HubSpot',
    pt: 'CRM: as tarefas e seu status voltam ao HubSpot',
  },
  items: [
    {
      product: 'crm',
      en: 'With writing to HubSpot turned on in the HubSpot sync, tasks go too. Changing a task here (status, title, notes, due date or owner) updates it in HubSpot, and a new task on a contact, company or deal that is in HubSpot is created there with its associations. If the same field changed on both sides, neither is overwritten and the task goes to the conflicts list. Tasks without a CRM record stay here, and the counts and the preview in the sync settings now have a Tasks row.',
      es: 'Con la escritura en HubSpot prendida en el sync de HubSpot, las tareas también salen. Cambiar una tarea acá (estado, título, notas, vencimiento o responsable) la actualiza en HubSpot, y una tarea nueva de un contacto, una empresa o un deal que está en HubSpot se crea allá con sus asociaciones. Si el mismo campo cambió de los dos lados no se pisa ninguno y la tarea pasa a la lista de conflictos. Las tareas sin un registro del CRM se quedan acá, y los conteos y la vista previa en los ajustes del sync ahora tienen una fila de Tareas.',
      pt: 'Com a escrita no HubSpot ligada na sincronização com o HubSpot, as tarefas também saem. Mudar uma tarefa aqui (status, título, notas, vencimento ou responsável) a atualiza no HubSpot, e uma tarefa nova de um contato, uma empresa ou um negócio que está no HubSpot é criada lá com suas associações. Se o mesmo campo mudou dos dois lados nenhum é sobrescrito e a tarefa vai para a lista de conflitos. As tarefas sem um registro do CRM ficam aqui, e as contagens e a prévia nos ajustes da sincronização agora têm uma linha de Tarefas.',
    },
  ],
} satisfies ChangelogEntry;
