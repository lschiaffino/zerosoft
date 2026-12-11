import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-0426-crm-meetings-columns-bulk-export',
  date: '2026-12-11',
  title: {
    en: 'CRM Meetings: columns, bulk edit and export',
    es: 'Reuniones del CRM: columnas, edición en masa y exportar',
    pt: 'Reuniões do CRM: colunas, edição em massa e exportação',
  },
  items: [
    {
      product: 'crm',
      en: 'The meetings list in CRM › Meetings has Edit columns: add Duration, Company, Deal or Logged on, reorder them and freeze the first one, and a saved view keeps the columns. Select meetings to set their outcome or owner in one go, delete them, or export them. Admins can also export the whole view to CSV with its dates, filters and sort.',
      es: 'La lista de CRM › Reuniones tiene Editar columnas: sumá Duración, Empresa, Deal o Registrada el, ordenalas y fijá la primera, y una vista guardada guarda las columnas. Elegí reuniones para fijarles el resultado o el responsable de una vez, borrarlas o exportarlas. Los admins también pueden exportar toda la vista a CSV con sus fechas, filtros y orden.',
      pt: 'A lista de CRM › Reuniões tem Editar colunas: adicione Duração, Empresa, Negócio ou Registrada em, reordene e fixe a primeira, e uma visualização salva guarda as colunas. Selecione reuniões para definir o resultado ou o responsável de uma vez, excluí-las ou exportá-las. Os admins também podem exportar a visualização inteira em CSV com suas datas, filtros e ordem.',
    },
  ],
} satisfies ChangelogEntry;
