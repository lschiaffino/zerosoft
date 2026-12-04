import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-1328-crm-columns-load-with-page',
  date: '2026-12-04',
  title: {
    en: 'CRM lists open with your columns',
    es: 'Las listas del CRM abren con tus columnas',
    pt: 'As listas do CRM abrem com as suas colunas',
  },
  items: [
    {
      product: 'crm',
      en: 'The columns you pick in Edit columns for Contacts, Companies and Deals (order, frozen first column and widths) now come with the page. Before, the table showed the default columns for a moment and then switched.',
      es: 'Las columnas que elegís en Editar columnas para Contactos, Empresas y Deals (orden, primera columna fija y anchos) ahora vienen con la página. Antes la tabla mostraba un momento las columnas de siempre y después cambiaba.',
      pt: 'As colunas que você escolhe em Editar colunas para Contatos, Empresas e Negócios (ordem, primeira coluna fixa e larguras) agora vêm com a página. Antes a tabela mostrava por um momento as colunas padrão e depois mudava.',
    },
  ],
} satisfies ChangelogEntry;
