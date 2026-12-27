import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-0100-crew-files-tab',
  date: '2026-12-26',
  title: {
    en: 'Crew: a Files tab to edit the repo, with image and Markdown previews',
    es: 'Crew: una pestaña Archivos para editar el repo, con vista previa de imágenes y Markdown',
    pt: 'Crew: uma aba Arquivos para editar o repo, com pré-visualização de imagens e Markdown',
  },
  items: [
    {
      product: 'crew',
      en: 'Add a Files tab to a workspace to browse and filter the repo, edit a file and save it with Cmd/Ctrl+S. If the agent changed the file after you opened it, Crew tells you instead of overwriting its work. Markdown opens as a preview you can switch to edit, and images show as they are.',
      es: 'Sumá una pestaña Archivos a un workspace para recorrer y filtrar el repo, editar un archivo y guardarlo con Cmd/Ctrl+S. Si el agente cambió el archivo después de que lo abriste, Crew te avisa en vez de pisar su trabajo. Los Markdown abren en vista previa y podés pasar a editarlos; las imágenes se ven tal cual.',
      pt: 'Adicione uma aba Arquivos a um workspace para navegar e filtrar o repo, editar um arquivo e salvar com Cmd/Ctrl+S. Se o agente mudou o arquivo depois que você abriu, o Crew avisa em vez de sobrescrever o trabalho dele. Markdown abre como pré-visualização que você pode passar para edição, e imagens aparecem como são.',
    },
  ],
} satisfies ChangelogEntry;
