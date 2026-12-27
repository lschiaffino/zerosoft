import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1526-crm-calls-bulk-export',
  date: '2026-12-25',
  title: {
    en: 'CRM: bulk edit and export on the Calls page',
    es: 'CRM: edición en masa y exportar en la página de Llamadas',
    pt: 'CRM: edição em massa e exportação na página de Chamadas',
  },
  items: [
    {
      product: 'crm',
      en: 'On CRM › Calls, select calls to set their outcome or owner at once, delete them or export them. Export view downloads the whole view as CSV with the date, duration, direction, channel, outcome, contact, company, deal and owner, and a view larger than the download limit arrives by email and stays in CRM › Exports. It follows the same export permission as the rest of the CRM.',
      es: 'En CRM › Llamadas, elegí llamadas para fijarles el resultado o el responsable de una vez, borrarlas o exportarlas. Exportar vista baja toda la vista en CSV con la fecha, la duración, la dirección, el canal, el resultado, el contacto, la empresa, el deal y el responsable, y una vista más grande que el tope de la descarga llega por mail y queda en CRM › Exports. Sigue el mismo permiso de exportar que el resto del CRM.',
      pt: 'Em CRM › Chamadas, selecione chamadas para definir o resultado ou o responsável de uma vez, excluí-las ou exportá-las. Exportar visualização baixa a visualização inteira em CSV com a data, a duração, a direção, o canal, o resultado, o contato, a empresa, o negócio e o responsável, e uma visualização maior que o limite do download chega por email e fica em CRM › Exports. Segue a mesma permissão de exportar do resto do CRM.',
    },
  ],
} satisfies ChangelogEntry;
