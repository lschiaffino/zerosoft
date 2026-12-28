import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-0046-crm-export-large-views',
  date: '2026-12-16',
  title: {
    en: 'CRM: export views with more than 10,000 records by email',
    es: 'CRM: exportar por mail las vistas de más de 10.000 registros',
    pt: 'CRM: exportar por email visualizações com mais de 10.000 registros',
  },
  items: [
    {
      product: 'crm',
      en: 'When Export view hits 10,000 rows on contacts, companies, deals, leads or a custom object, the notice now offers to email you the whole view, like HubSpot. The file is prepared in the background with the same filters, order and columns, up to 100,000 rows, and you get an email with a link when it is ready. Your exports are also listed in CRM › Exports (linked from Settings › Import and export) for 7 days, and only the person who asked can download them, with the records and properties they can see at that moment.',
      es: 'Cuando Exportar vista llega a las 10.000 filas en contactos, empresas, deals, leads o un objeto propio, el aviso ahora ofrece mandarte la vista entera por mail, como HubSpot. El archivo se arma en segundo plano con los mismos filtros, orden y columnas, hasta 100.000 filas, y te llega un mail con el link cuando está listo. Tus exports también quedan en CRM › Exports (con un link desde Ajustes › Importar y exportar) durante 7 días, y solo los baja quien los pidió, con los registros y propiedades que ve en ese momento.',
      pt: 'Quando Exportar visualização chega a 10.000 linhas em contatos, empresas, negócios, leads ou um objeto personalizado, o aviso agora oferece enviar a visualização inteira por email, como o HubSpot. O arquivo é preparado em segundo plano com os mesmos filtros, ordem e colunas, até 100.000 linhas, e chega um email com o link quando está pronto. Suas exportações também ficam em CRM › Exportações (com um link em Configurações › Importar e exportar) por 7 dias, e só quem pediu pode baixá-las, com os registros e propriedades que vê naquele momento.',
    },
  ],
} satisfies ChangelogEntry;
