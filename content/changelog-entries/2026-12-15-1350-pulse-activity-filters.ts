import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-1350-pulse-activity-filters',
  date: '2026-12-15',
  title: {
    en: 'Pulse: filters and raw JSON in Activity',
    es: 'Pulse: filtros y JSON crudo en Actividad',
    pt: 'Pulse: filtros e JSON bruto em Atividade',
  },
  items: [
    {
      product: 'pulse',
      en: 'Activity now takes up to 10 event or person property filters and a From and Until date. With an Until time the list shows the events up to that moment and stops following new ones.',
      es: 'Actividad ahora acepta hasta 10 filtros por propiedad del evento o de la persona y un Desde y un Hasta. Con una hora en Hasta la lista muestra los eventos hasta ese momento y deja de seguir los nuevos.',
      pt: 'Atividade agora aceita até 10 filtros por propriedade do evento ou da pessoa e um De e um Até. Com um horário em Até a lista mostra os eventos até esse momento e deixa de acompanhar os novos.',
    },
    {
      product: 'pulse',
      en: 'Each event opens as properties or as raw JSON, with a button to copy the JSON.',
      es: 'Cada evento se abre como propiedades o como JSON crudo, con un botón para copiar el JSON.',
      pt: 'Cada evento abre como propriedades ou como JSON bruto, com um botão para copiar o JSON.',
    },
  ],
} satisfies ChangelogEntry;
