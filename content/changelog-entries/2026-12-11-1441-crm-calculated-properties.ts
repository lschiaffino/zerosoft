import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-1441-crm-calculated-properties',
  date: '2026-12-11',
  title: {
    en: 'CRM: calculation and rollup properties',
    es: 'CRM: propiedades de cálculo y rollup',
    pt: 'CRM: propriedades de cálculo e rollup',
  },
  items: [
    {
      product: 'crm',
      en: 'Admins can create calculated properties in CRM › Settings › Data for contacts, companies and deals: add, subtract, multiply, divide, min or max of two properties or a constant, or the days between two dates. Rollups count, sum, average or take the min or max of a property of the associated records, like the revenue of won deals per company or the number of contacts. Values are read-only, update on every change, including imports and the HubSpot sync, and can be filtered, sorted, shown as a column and exported.',
      es: 'Los admins pueden crear propiedades calculadas en CRM › Ajustes › Datos para contactos, empresas y deals: suma, resta, multiplicación, división, mínimo o máximo de dos propiedades o una constante, o los días entre dos fechas. Los rollups cuentan, suman, promedian o toman el mínimo o el máximo de una propiedad de los registros asociados, como los ingresos de deals ganados por empresa o la cantidad de contactos. Los valores son de solo lectura, se actualizan con cada cambio, también importaciones y la sync con HubSpot, y se pueden filtrar, ordenar, mostrar como columna y exportar.',
      pt: 'Admins podem criar propriedades calculadas em CRM › Configurações › Dados para contatos, empresas e negócios: soma, subtração, multiplicação, divisão, mínimo ou máximo de duas propriedades ou uma constante, ou os dias entre duas datas. Os rollups contam, somam, tiram a média ou pegam o mínimo ou o máximo de uma propriedade dos registros associados, como a receita de negócios ganhos por empresa ou o número de contatos. Os valores são só leitura, atualizam a cada mudança, inclusive importações e a sincronização com o HubSpot, e podem ser filtrados, ordenados, mostrados como coluna e exportados.',
    },
  ],
} satisfies ChangelogEntry;
