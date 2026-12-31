import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-0048-crm-import-activities',
  date: '2026-12-19',
  title: {
    en: 'CRM: import notes, calls, meetings and tasks from a file',
    es: 'CRM: importar notas, llamadas, reuniones y tareas desde un archivo',
    pt: 'CRM: importar notas, ligações, reuniões e tarefas de um arquivo',
  },
  items: [
    {
      product: 'crm',
      en: 'Settings › Import and export now imports activities from a CSV or Excel file, including the notes, calls, meetings, tasks and emails that HubSpot exports. Each row has a type, subject, body and date, plus direction, outcome and duration for calls and meetings and a status for tasks. It is associated with a contact (by record ID or email), a company (by record ID, domain or name) and a deal (by record ID or name) that already exist and that you can see. The activity shows on their timelines with its original date. Rows that match nothing are listed with the reason, a Record ID column updates an existing activity, and the import history can undo the whole file.',
      es: 'Ajustes › Importar y exportar ahora importa actividades desde un CSV o Excel, también las notas, llamadas, reuniones, tareas y emails que exporta HubSpot. Cada fila tiene tipo, asunto, cuerpo y fecha, más dirección, resultado y duración en llamadas y reuniones, y estado en tareas. Se asocia a un contacto (por Record ID o email), una empresa (por Record ID, dominio o nombre) y un deal (por Record ID o nombre) que ya existen y que ves. La actividad aparece en sus timelines con su fecha original. Las filas que no encuentran nada quedan listadas con el motivo, una columna Record ID actualiza una actividad que ya existe, y el historial de imports deshace el archivo entero.',
      pt: 'Configurações › Importar e exportar agora importa atividades de um CSV ou Excel, inclusive as notas, ligações, reuniões, tarefas e emails que o HubSpot exporta. Cada linha tem tipo, assunto, corpo e data, mais direção, resultado e duração em ligações e reuniões, e status em tarefas. Ela é associada a um contato (por Record ID ou email), uma empresa (por Record ID, domínio ou nome) e um negócio (por Record ID ou nome) que já existem e que você vê. A atividade aparece nos timelines deles com a data original. As linhas que não encontram nada ficam listadas com o motivo, uma coluna Record ID atualiza uma atividade que já existe, e o histórico de importações desfaz o arquivo inteiro.',
    },
  ],
} satisfies ChangelogEntry;
