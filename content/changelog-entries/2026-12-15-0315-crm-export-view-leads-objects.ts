import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-0315-crm-export-view-leads-objects',
  date: '2026-12-15',
  title: {
    en: 'CRM: export the view from leads and custom objects',
    es: 'CRM: exportar la vista desde leads y objetos propios',
    pt: 'CRM: exportar a visualização em leads e objetos personalizados',
  },
  items: [
    {
      product: 'crm',
      en: 'The lead list and every custom object list now have Export view, like contacts, companies and deals: it asks for CSV or Excel and downloads what the list shows, with its search, filters and order, up to 10,000 rows, and says so when the view has more. Only admins and people with the CRM export permission see it, and the file only has the records and properties that person can see.',
      es: 'El listado de leads y el de cada objeto propio ahora tienen Exportar vista, como contactos, empresas y deals: pregunta CSV o Excel y baja lo que muestra el listado, con su búsqueda, sus filtros y su orden, hasta 10.000 filas, y avisa cuando la vista tiene más. Solo lo ven los admins y quienes tienen el permiso de exportar del CRM, y el archivo trae solo los registros y propiedades que esa persona ve.',
      pt: 'A lista de leads e a de cada objeto personalizado agora têm Exportar visualização, como contatos, empresas e negócios: pergunta CSV ou Excel e baixa o que a lista mostra, com sua busca, seus filtros e sua ordem, até 10.000 linhas, e avisa quando a visualização tem mais. Só veem os admins e quem tem a permissão de exportar do CRM, e o arquivo traz só os registros e propriedades que essa pessoa vê.',
    },
  ],
} satisfies ChangelogEntry;
