import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-1529-crm-list-subfolders',
  date: '2026-12-10',
  title: {
    en: 'CRM: subfolders for lists',
    es: 'CRM: subcarpetas para listas',
    pt: 'CRM: subpastas para listas',
  },
  items: [
    {
      product: 'crm',
      en: 'List folders in the CRM can hold subfolders, as in HubSpot, up to four levels. Open a folder to create a subfolder or move the folder into another one; a folder never goes inside itself or one of its subfolders. The folders on the left form a tree you can fold and walk with the arrow keys, an open folder shows its path and its subfolders above its lists, and deleting a folder moves its lists and subfolders up one level. On a phone, the list table has a select-all checkbox above the cards.',
      es: 'Las carpetas de listas del CRM pueden tener subcarpetas, como en HubSpot, hasta cuatro niveles. Abrí una carpeta para crear una subcarpeta o moverla dentro de otra; una carpeta nunca va dentro de sí misma ni de una de sus subcarpetas. Las carpetas de la izquierda forman un árbol que se pliega y se recorre con las flechas, una carpeta abierta muestra su ruta y sus subcarpetas arriba de sus listas, y al borrar una carpeta sus listas y subcarpetas suben un nivel. En el teléfono, la tabla de listas tiene una casilla de seleccionar todo arriba de las tarjetas.',
      pt: 'As pastas de listas do CRM podem ter subpastas, como no HubSpot, até quatro níveis. Abra uma pasta para criar uma subpasta ou movê-la para dentro de outra; uma pasta nunca vai para dentro de si mesma nem de uma das subpastas dela. As pastas à esquerda formam uma árvore que se recolhe e se percorre com as setas, uma pasta aberta mostra o caminho e as subpastas acima das listas, e ao excluir uma pasta as listas e subpastas dela sobem um nível. No celular, a tabela de listas tem uma caixa de selecionar tudo acima dos cartões.',
    },
  ],
} satisfies ChangelogEntry;
