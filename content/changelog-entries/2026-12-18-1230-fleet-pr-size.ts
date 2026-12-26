import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-1230-fleet-pr-size',
  date: '2026-12-18',
  title: {
    en: 'Fleet: each pull request shows how big it is',
    es: 'Fleet: cada pull request muestra qué tan grande es',
    pt: 'Fleet: cada pull request mostra o tamanho que tem',
  },
  items: [
    {
      product: 'fleet',
      en: 'Fleet › Pull requests shows the lines added and deleted next to each pull request, and the number of files changed when you hover it, so you can tell a one-line fix from a 600-line change before opening it. It fills in on the next sync.',
      es: 'Fleet › Pull requests muestra las líneas agregadas y borradas junto a cada pull request, y la cantidad de archivos cambiados al pasar el mouse, para distinguir un arreglo de una línea de un cambio de 600 antes de abrirlo. Se completa en la próxima sincronización.',
      pt: 'Fleet › Pull requests mostra as linhas adicionadas e removidas ao lado de cada pull request, e a quantidade de arquivos alterados ao passar o mouse, para distinguir um ajuste de uma linha de uma mudança de 600 antes de abrir. Preenche na próxima sincronização.',
    },
  ],
} satisfies ChangelogEntry;
