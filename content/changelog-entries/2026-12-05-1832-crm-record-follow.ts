import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-1832-crm-record-follow',
  date: '2026-12-05',
  title: {
    en: 'CRM: follow a record to get its notifications',
    es: 'CRM: seguí un registro para recibir sus avisos',
    pt: 'CRM: siga um registro para receber os avisos',
  },
  items: [
    {
      product: 'crm',
      en: 'Contacts, companies, deals and leads have a Follow button, and the table can follow the selected rows. The owner follows their records by default. When someone adds a note, logs a call, email or meeting, creates a task, comments on an activity or changes the stage, followers get a notification in the app. Each event notifies once, people who were mentioned only get the mention, and nobody is notified about a record they cannot see. Filter by "Records I follow" and save it as a view.',
      es: 'Los contactos, empresas, deals y leads tienen un botón Seguir, y desde la tabla se pueden seguir las filas elegidas. El owner sigue sus registros por defecto. Cuando alguien agrega una nota, registra una llamada, un correo o una reunión, crea una tarea, comenta una actividad o cambia la etapa, quienes lo siguen reciben un aviso en la app. Cada evento avisa una vez, a quien mencionaron le llega solo la mención, y nadie recibe avisos de un registro que no puede ver. Filtrá por "Registros que sigo" y guardalo como vista.',
      pt: 'Contatos, empresas, negócios e leads têm um botão Seguir, e pela tabela dá para seguir as linhas escolhidas. O responsável segue seus registros por padrão. Quando alguém adiciona uma nota, registra uma ligação, um e-mail ou uma reunião, cria uma tarefa, comenta uma atividade ou muda a etapa, quem segue recebe um aviso no app. Cada evento avisa uma vez, quem foi mencionado recebe só a menção, e ninguém recebe avisos de um registro que não pode ver. Filtre por "Registros que sigo" e salve como visualização.',
    },
  ],
} satisfies ChangelogEntry;
