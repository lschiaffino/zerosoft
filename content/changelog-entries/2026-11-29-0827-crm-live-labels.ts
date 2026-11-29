import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-0827-crm-live-labels',
  date: '2026-11-29',
  title: {
    en: 'CRM: renamed properties and options show up live',
    es: 'CRM: las propiedades y opciones renombradas se ven en vivo',
    pt: 'CRM: propriedades e opções renomeadas aparecem ao vivo',
  },
  items: [
    {
      product: 'crm',
      en: 'When an admin renames a built-in property or a property option in Settings › Data, every teammate with the CRM open sees the new name within seconds, without reloading: in tables, records, boards, reports and dashboards.',
      es: 'Cuando un admin renombra una propiedad de fábrica o una opción en Ajustes › Datos, todo el equipo con el CRM abierto ve el nombre nuevo en segundos, sin recargar: en tablas, fichas, boards, reportes y dashboards.',
      pt: 'Quando um admin renomeia uma propriedade padrão ou uma opção em Ajustes › Dados, toda a equipe com o CRM aberto vê o nome novo em segundos, sem recarregar: em tabelas, registros, quadros, relatórios e dashboards.',
    },
  ],
} satisfies ChangelogEntry;
