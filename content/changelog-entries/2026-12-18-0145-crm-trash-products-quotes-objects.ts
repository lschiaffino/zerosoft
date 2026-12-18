import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-0145-crm-trash-products-quotes-objects',
  date: '2026-12-18',
  title: {
    en: 'CRM: products, quotes and custom object records go to the recycle bin',
    es: 'CRM: productos, cotizaciones y registros de objetos propios van a la papelera',
    pt: 'CRM: produtos, cotações e registros de objetos próprios vão para a lixeira',
  },
  items: [
    {
      product: 'crm',
      en: 'Deleting a product, a quote or a custom object record now moves it to the recycle bin for 90 days, as in HubSpot, instead of deleting it for good. Each one has its own tab in the bin. A restored product is linked again to the deal line items that used it, a quote comes back with its number and signature, and a custom object record with its associations, notes and tasks; the notice after restoring opens it. Deleting a custom object still removes its records for good.',
      es: 'Borrar un producto, una cotización o un registro de un objeto propio ahora lo manda a la papelera por 90 días, como en HubSpot, en vez de borrarlo del todo. Cada uno tiene su pestaña en la papelera. Un producto restaurado vuelve a quedar vinculado a las líneas de los deals que lo usaban, una cotización vuelve con su número y su firma, y un registro de objeto propio con sus asociaciones, notas y tareas; el aviso al restaurar lo abre. Borrar un objeto propio sigue borrando sus registros del todo.',
      pt: 'Excluir um produto, uma cotação ou um registro de um objeto próprio agora o leva para a lixeira por 90 dias, como no HubSpot, em vez de excluí-lo de vez. Cada um tem sua aba na lixeira. Um produto restaurado volta a ficar vinculado às linhas dos negócios que o usavam, uma cotação volta com seu número e sua assinatura, e um registro de objeto próprio com suas associações, notas e tarefas; o aviso ao restaurar o abre. Excluir um objeto próprio continua excluindo seus registros de vez.',
    },
  ],
} satisfies ChangelogEntry;
