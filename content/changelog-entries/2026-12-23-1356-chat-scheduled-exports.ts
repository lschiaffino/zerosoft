import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-1356-chat-scheduled-exports',
  date: '2026-12-23',
  title: {
    en: 'Scheduled exports of chats, tickets and tasks',
    es: 'Exportaciones programadas de chats, tickets y tareas',
    pt: 'Exportações agendadas de conversas, tickets e tarefas',
  },
  items: [
    {
      product: 'groups',
      en: 'Lines settings have an Exports tab: pick chats, tickets or tasks, every day, week or month at a time, and the admins who get it. A CSV arrives by email with what each person can see in Lines at that moment. Send it now, edit it or delete it from the list, and download the same CSVs on the spot. Tasks can now be downloaded as a CSV too.',
      es: 'Los ajustes de Lines tienen la pestaña Exportaciones: elegís chats, tickets o tareas, cada día, semana o mes a una hora, y los admins que la reciben. Llega un CSV por mail con lo que cada persona ve en Lines en ese momento. Se puede mandar ahora, editar o borrar desde la lista, y bajar los mismos CSV en el momento. Las tareas ahora también se bajan como CSV.',
      pt: 'As configurações do Lines têm a aba Exportações: escolha conversas, tickets ou tarefas, todo dia, semana ou mês num horário, e os admins que recebem. Chega um CSV por e-mail com o que cada pessoa vê no Lines naquele momento. Dá para enviar agora, editar ou apagar pela lista, e baixar os mesmos CSV na hora. As tarefas agora também podem ser baixadas como CSV.',
    },
    {
      product: 'inbox',
      en: 'Inbox settings have Scheduled exports too: a CSV of your chats, or of the messages of the period, sent to your own email every day, week or month, and the same files to download now.',
      es: 'Los ajustes de Inbox también tienen Exportaciones programadas: un CSV de tus chats, o de los mensajes del período, que te llega por mail cada día, semana o mes, y los mismos archivos para bajar ahora.',
      pt: 'As configurações do Inbox também têm Exportações agendadas: um CSV das suas conversas, ou das mensagens do período, enviado para o seu e-mail todo dia, semana ou mês, e os mesmos arquivos para baixar agora.',
    },
  ],
} satisfies ChangelogEntry;
