import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-0822-crm-labels-reports',
  date: '2026-11-29',
  title: {
    en: 'CRM: renamed properties in reports and dashboards',
    es: 'CRM: propiedades renombradas en reportes y dashboards',
    pt: 'CRM: propriedades renomeadas em relatórios e dashboards',
  },
  items: [
    {
      product: 'crm',
      en: 'Built-in properties you renamed in Settings › Data now show with their new name in custom report fields (and the dashboard widgets made from them), in the columns of a dashboard’s record list, and in the lifecycle filter of the contacts and companies list bar.',
      es: 'Las propiedades de fábrica que renombraste en Ajustes › Datos ahora se ven con su nombre nuevo en los campos de los reportes propios (y en los widgets de dashboard que salen de ellos), en las columnas de la lista de registros de un dashboard y en el filtro de lifecycle de la barra de contactos y de empresas.',
      pt: 'As propriedades padrão que você renomeou em Ajustes › Dados agora aparecem com o nome novo nos campos dos relatórios personalizados (e nos widgets de dashboard feitos com eles), nas colunas da lista de registros de um dashboard e no filtro de lifecycle da barra de contatos e de empresas.',
    },
  ],
} satisfies ChangelogEntry;
