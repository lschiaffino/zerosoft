import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-0359-crm-priority-options',
  date: '2026-11-29',
  title: {
    en: 'CRM: your own deal priorities',
    es: 'CRM: tus propias prioridades de deal',
    pt: 'CRM: suas próprias prioridades de negócio',
  },
  items: [
    {
      product: 'crm',
      en: 'Deal priority options are now editable in Settings › Data: add priorities such as Urgent, rename High, reorder or archive them. The deal page, preview, create form, board cards, filters, reports, bulk edit, CSV import and the AI assistant use your list, and a deal keeps an archived priority. Task priorities do not change.',
      es: 'Las opciones de prioridad del deal ahora se editan en Ajustes › Datos: sumá prioridades como Urgente, renombrá Alta, ordenalas o archivalas. La ficha del deal, la vista previa, el formulario de alta, las tarjetas del board, los filtros, los reportes, la edición en masa, el import CSV y el asistente de IA usan tu lista, y un deal conserva una prioridad archivada. Las prioridades de las tareas no cambian.',
      pt: 'As opções de prioridade do negócio agora são editadas em Ajustes › Dados: adicione prioridades como Urgente, renomeie Alta, ordene ou arquive. A página do negócio, a prévia, o formulário de criação, os cartões do quadro, os filtros, os relatórios, a edição em massa, a importação CSV e o assistente de IA usam a sua lista, e um negócio mantém uma prioridade arquivada. As prioridades das tarefas não mudam.',
    },
  ],
} satisfies ChangelogEntry;
