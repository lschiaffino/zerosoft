import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-1850-crm-record-custom-cards',
  date: '2026-12-12',
  title: {
    en: 'CRM: cards of your own on the record page',
    es: 'CRM: tarjetas propias en la ficha',
    pt: 'CRM: cartões próprios na página do registro',
  },
  items: [
    {
      product: 'crm',
      en: 'In Settings › Data › Record page, admins can build up to ten cards of their own per view. A properties card has a title and the properties you pick, edited inline like About. A report card shows one of your custom reports filtered to the open record, such as the deals of this company by stage, and links to the full report. Place them in either column or in a custom tab. Properties hidden by field permissions never show, and the report counts only the records each person can see. Report cards work on contacts, companies and deals.',
      es: 'En Ajustes › Datos › Ficha de registro, los admins pueden armar hasta diez tarjetas propias por vista. Una tarjeta de propiedades lleva un título y las propiedades que elijas, editables en línea como en Acerca de. Una tarjeta de reporte muestra uno de tus reportes propios filtrado al registro abierto, como los negocios de esta empresa por etapa, con el link al reporte completo. Van en cualquiera de las dos columnas o en una pestaña propia. Las propiedades ocultas por permisos de campo nunca aparecen, y el reporte cuenta solo los registros que cada persona puede ver. Las tarjetas de reporte andan en contactos, empresas y negocios.',
      pt: 'Em Configurações › Dados › Página do registro, os admins podem montar até dez cartões próprios por visão. Um cartão de propriedades tem um título e as propriedades que você escolher, editáveis na linha como em Sobre. Um cartão de relatório mostra um dos seus relatórios próprios filtrado ao registro aberto, como os negócios desta empresa por etapa, com o link para o relatório completo. Eles vão em qualquer uma das duas colunas ou em uma aba própria. Propriedades ocultas por permissões de campo nunca aparecem, e o relatório conta só os registros que cada pessoa pode ver. Os cartões de relatório funcionam em contatos, empresas e negócios.',
    },
  ],
} satisfies ChangelogEntry;
