import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-0630-docs-replace-file',
  date: '2026-12-29',
  title: {
    en: 'Docs: replace an image or file in place',
    es: 'Docs: reemplazá una imagen o un archivo en su lugar',
    pt: 'Docs: substitua uma imagem ou um arquivo no mesmo lugar',
  },
  items: [
    {
      product: 'docs',
      en: 'Images, videos, audio, PDFs and files have a Replace button in their toolbar and a Replace option in the block menu. Pick another file and it takes the same spot: the caption, width and alignment stay, and links and comments on the block still point to it. While it uploads you can cancel and the old file stays. Notes gets it too.',
      es: 'Las imágenes, videos, audios, PDFs y archivos tienen un botón Reemplazar en su barra y la opción Reemplazar en el menú del bloque. Elegís otro archivo y ocupa el mismo lugar: la leyenda, el ancho y la alineación quedan, y los links y comentarios del bloque siguen apuntando a él. Mientras sube lo podés cancelar y queda el archivo anterior. También anda en Notes.',
      pt: 'Imagens, vídeos, áudios, PDFs e arquivos têm um botão Substituir na barra e a opção Substituir no menu do bloco. Escolha outro arquivo e ele ocupa o mesmo lugar: a legenda, a largura e o alinhamento ficam, e os links e comentários do bloco continuam apontando para ele. Enquanto envia, dá para cancelar e o arquivo anterior fica. Também funciona no Notes.',
    },
  ],
} satisfies ChangelogEntry;
