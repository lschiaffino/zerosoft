import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-2253-crew-pdf-preview',
  date: '2026-12-27',
  title: {
    en: 'Crew: PDFs open in the Files tab',
    es: 'Crew: los PDFs se abren en la pestaña Archivos',
    pt: 'Crew: os PDFs abrem na aba Arquivos',
  },
  items: [
    {
      product: 'crew',
      en: 'Open a PDF from the repo of a workspace in the Files tab and you see its pages, one below the other, with a button to download it. It works up to 3 MB. The pages are drawn as images in your browser and nothing in the file runs. A file named .pdf that is not a PDF shows as a binary file.',
      es: 'Abrí un PDF del repo de un workspace en la pestaña Archivos y ves sus páginas, una abajo de la otra, con un botón para descargarlo. Anda con archivos de hasta 3 MB. Las páginas se dibujan como imágenes en tu navegador y no se ejecuta nada del archivo. Un archivo que se llama .pdf pero no es un PDF se muestra como binario.',
      pt: 'Abra um PDF do repo de um workspace na aba Arquivos e você vê as páginas, uma embaixo da outra, com um botão para baixar. Funciona com arquivos de até 3 MB. As páginas são desenhadas como imagens no seu navegador e nada do arquivo é executado. Um arquivo chamado .pdf que não é um PDF aparece como binário.',
    },
  ],
} satisfies ChangelogEntry;
