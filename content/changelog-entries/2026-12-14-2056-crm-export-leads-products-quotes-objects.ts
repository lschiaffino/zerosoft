import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-2056-crm-export-leads-products-quotes-objects',
  date: '2026-12-14',
  title: {
    en: 'CRM: export leads, products, quotes and custom objects',
    es: 'CRM: exportar leads, productos, cotizaciones y objetos propios',
    pt: 'CRM: exportar leads, produtos, cotações e objetos personalizados',
  },
  items: [
    {
      product: 'crm',
      en: 'CRM › Settings › Import and export now also exports leads, the product library, quotes and the records of each custom object, as CSV or Excel. Stages, sources, owners, contacts, companies and deals come by name, prices and totals as numbers, each quote lists its line items, and every custom property the person can see gets its own column. Only admins and people with the CRM export permission can export, and the file only has the records and properties that person can see.',
      es: 'CRM › Ajustes › Importar y exportar ahora también exporta leads, el catálogo de productos, las cotizaciones y los registros de cada objeto propio, en CSV o Excel. Etapas, fuentes, responsables, contactos, empresas y deals salen con su nombre, precios y totales como números, cada cotización lista sus líneas y cada propiedad propia que la persona ve tiene su columna. Solo exportan los admins y quienes tienen el permiso de exportar del CRM, y el archivo trae solo los registros y propiedades que esa persona ve.',
      pt: 'CRM › Configurações › Importar e exportar agora também exporta leads, o catálogo de produtos, as cotações e os registros de cada objeto personalizado, em CSV ou Excel. Etapas, origens, responsáveis, contatos, empresas e negócios saem com o nome, preços e totais como números, cada cotação lista seus itens e cada propriedade personalizada que a pessoa vê tem sua coluna. Só exportam os admins e quem tem a permissão de exportar do CRM, e o arquivo traz só os registros e propriedades que essa pessoa vê.',
    },
  ],
} satisfies ChangelogEntry;
