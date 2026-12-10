import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-0935-crm-list-folders',
  date: '2026-12-10',
  title: {
    en: 'CRM: folders for lists',
    es: 'CRM: carpetas para listas',
    pt: 'CRM: pastas para listas',
  },
  items: [
    {
      product: 'crm',
      en: 'The CRM Lists page has folders, like the one in HubSpot. On the left you see All lists, Unfiled lists and your folders, each with how many lists it has, and the table shows the folder of each list. Create a folder, open it to rename or delete it (its lists go back to Unfiled lists), and move one list or several selected ones to a folder, or create a new folder while moving. A list you create while a folder is open goes into that folder. Folders do not change who can see each list.',
      es: 'La página de Listas del CRM tiene carpetas, como la de HubSpot. A la izquierda están Todas las listas, Listas sin carpeta y tus carpetas, cada una con cuántas listas tiene, y la tabla muestra la carpeta de cada lista. Creá una carpeta, abrila para renombrarla o borrarla (sus listas pasan a Listas sin carpeta), y mové una lista o varias seleccionadas a una carpeta, o creá una carpeta nueva al mover. Una lista que creás con una carpeta abierta queda en esa carpeta. Las carpetas no cambian quién puede ver cada lista.',
      pt: 'A página de Listas do CRM tem pastas, como a do HubSpot. À esquerda ficam Todas as listas, Listas sem pasta e as suas pastas, cada uma com quantas listas tem, e a tabela mostra a pasta de cada lista. Crie uma pasta, abra-a para renomear ou excluir (as listas dela voltam para Listas sem pasta), e mova uma lista ou várias selecionadas para uma pasta, ou crie uma pasta nova ao mover. Uma lista criada com uma pasta aberta fica nessa pasta. As pastas não mudam quem pode ver cada lista.',
    },
  ],
} satisfies ChangelogEntry;
