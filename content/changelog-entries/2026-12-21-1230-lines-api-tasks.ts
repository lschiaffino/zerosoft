import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-1230-lines-api-tasks',
  date: '2026-12-21',
  title: {
    en: 'Lines: tasks in the public API',
    es: 'Lines: tareas en la API pública',
    pt: 'Lines: tarefas na API pública',
  },
  items: [
    {
      product: 'groups',
      en: 'The tasks you create from a chat or a message can now be listed, created, edited, completed and deleted through the API (/api/v1/groups/tasks), with the same API key you use for tickets. A key only sees the tasks of the chats its person can see, and the tasks also show up in the CRM like the ones made in the app.',
      es: 'Las tareas que creás desde un chat o un mensaje ahora se pueden listar, crear, editar, completar y borrar por la API (/api/v1/groups/tasks), con la misma API key que usás para los tickets. Una key solo ve las tareas de los chats que su persona puede ver, y las tareas también aparecen en el CRM como las creadas en la app.',
      pt: 'As tarefas que você cria a partir de uma conversa ou mensagem agora podem ser listadas, criadas, editadas, concluídas e apagadas pela API (/api/v1/groups/tasks), com a mesma API key dos tickets. Uma key só vê as tarefas das conversas que a pessoa dela pode ver, e as tarefas também aparecem no CRM como as criadas no app.',
    },
  ],
} satisfies ChangelogEntry;
