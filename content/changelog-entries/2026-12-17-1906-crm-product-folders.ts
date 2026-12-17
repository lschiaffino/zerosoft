import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-1906-crm-product-folders',
  date: '2026-12-17',
  title: {
    en: 'CRM: folders in the product catalog',
    es: 'CRM: carpetas en el catálogo de productos',
    pt: 'CRM: pastas no catálogo de produtos',
  },
  items: [
    {
      product: 'crm',
      en: 'Products can go in folders, as in the HubSpot product library. The catalog shows All products, No folder and each folder with its count; owners and admins create, rename and delete folders and pick the folder when they create or edit a product (a new product starts in the open folder). On a deal, the product picker groups products by folder. Deleting a folder keeps its products, with no folder. The export and the API carry the folder too.',
      es: 'Los productos pueden ir en carpetas, como en la biblioteca de productos de HubSpot. El catálogo muestra Todos los productos, Sin carpeta y cada carpeta con su conteo; el dueño y los admins crean, renombran y borran carpetas y eligen la carpeta al crear o editar un producto (uno nuevo arranca en la carpeta abierta). En un deal, el selector de productos los agrupa por carpeta. Borrar una carpeta conserva sus productos, sin carpeta. El export y la API también llevan la carpeta.',
      pt: 'Os produtos podem ir em pastas, como na biblioteca de produtos do HubSpot. O catálogo mostra Todos os produtos, Sem pasta e cada pasta com sua contagem; o dono e os admins criam, renomeiam e excluem pastas e escolhem a pasta ao criar ou editar um produto (um novo começa na pasta aberta). Em um negócio, o seletor de produtos os agrupa por pasta. Excluir uma pasta mantém seus produtos, sem pasta. A exportação e a API também levam a pasta.',
    },
  ],
} satisfies ChangelogEntry;
