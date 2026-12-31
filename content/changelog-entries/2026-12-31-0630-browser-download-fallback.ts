import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-0630-browser-download-fallback',
  date: '2026-12-31',
  title: {
    en: 'Browser: one clear button when the latest build cannot be found',
    es: 'Browser: un solo botón claro cuando no se encuentra la última versión',
    pt: 'Browser: um só botão claro quando a última versão não é encontrada',
  },
  items: [
    {
      product: 'browser',
      en: 'When GitHub does not answer, the download page no longer shows a Download for Mac button that only opened the list of versions next to a second button going to the same place. It now says the latest build could not be found and offers one button to all versions.',
      es: 'Cuando GitHub no responde, la página de descarga ya no muestra un botón Descargar para Mac que solo abría la lista de versiones al lado de otro que iba al mismo lugar. Ahora dice que no se encontró la última versión y ofrece un solo botón a todas las versiones.',
      pt: 'Quando o GitHub não responde, a página de download não mostra mais um botão Baixar para Mac que só abria a lista de versões ao lado de outro que ia para o mesmo lugar. Agora diz que a última versão não foi encontrada e oferece um só botão para todas as versões.',
    },
  ],
} satisfies ChangelogEntry;
