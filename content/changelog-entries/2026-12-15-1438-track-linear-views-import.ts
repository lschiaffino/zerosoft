import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-1438-track-linear-views-import',
  date: '2026-12-15',
  title: {
    en: 'Track: your Linear saved views come along in the import',
    es: 'Track: tus vistas guardadas de Linear vienen con el import',
    pt: 'Track: suas visualizações salvas do Linear vêm com a importação',
  },
  items: [
    {
      product: 'track',
      en: 'Importing from Linear by API now brings your saved views. Team views land in that team and workspace views in Issues, personal or shared as they were, with their filters (status, assignee, labels, priority, project, cycle, estimate, dates, relations and text), grouping, order and layout. Labels nobody used yet come too. If a view used a condition Track has no equivalent for, such as the active cycle or a project milestone, it comes in without it and the import tells you which to check. Importing again updates the views that changed in Linear.',
      es: 'Importar desde Linear por API ahora trae tus vistas guardadas. Las de un team quedan en ese team y las del workspace en Issues, personales o compartidas como estaban, con sus filtros (estado, asignado, labels, prioridad, project, cycle, estimación, fechas, relaciones y texto), agrupado, orden y diseño. También vienen los labels que todavía nadie usó. Si una vista usaba una condición que Track no tiene, como el cycle activo o un milestone de project, entra sin ella y el import te avisa para que la revises. Importar de nuevo actualiza las vistas que cambiaron en Linear.',
      pt: 'Importar do Linear por API agora traz suas visualizações salvas. As de um team ficam nesse team e as do workspace em Issues, pessoais ou compartilhadas como estavam, com os filtros (status, responsável, labels, prioridade, project, cycle, estimativa, datas, relações e texto), agrupamento, ordem e layout. Também vêm os labels que ninguém usou ainda. Se uma visualização usava uma condição que o Track não tem, como o cycle ativo ou um milestone de project, ela entra sem essa condição e a importação avisa para você conferir. Importar de novo atualiza as visualizações que mudaram no Linear.',
    },
  ],
} satisfies ChangelogEntry;
