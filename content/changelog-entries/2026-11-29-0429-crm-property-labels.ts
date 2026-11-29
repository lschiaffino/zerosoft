import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-0429-crm-property-labels',
  date: '2026-11-29',
  title: {
    en: 'CRM: rename built-in properties',
    es: 'CRM: renombrá las propiedades de fábrica',
    pt: 'CRM: renomeie as propriedades padrão',
  },
  items: [
    {
      product: 'crm',
      en: 'In Settings › Data, Property names lets admins give the built-in properties of contacts, companies and deals their own names, for example Customer stage instead of Lifecycle stage. The new name shows on record pages, previews, tables, filters, create forms, board cards and the history. Leave it empty to go back to the default.',
      es: 'En Ajustes › Datos, Nombres de propiedades permite a los admins ponerle nombres propios a las propiedades de fábrica de contactos, empresas y deals, por ejemplo Etapa del cliente en lugar de Lifecycle stage. El nombre nuevo se ve en las fichas, las vistas previas, las tablas, los filtros, los formularios de alta, las tarjetas del board y el historial. Dejalo vacío para volver al de siempre.',
      pt: 'Em Ajustes › Dados, Nomes de propriedades permite aos admins dar nomes próprios às propriedades padrão de contatos, empresas e negócios, por exemplo Estágio do cliente em vez de Lifecycle stage. O nome novo aparece nos registros, prévias, tabelas, filtros, formulários de criação, cartões do quadro e histórico. Deixe vazio para voltar ao padrão.',
    },
  ],
} satisfies ChangelogEntry;
