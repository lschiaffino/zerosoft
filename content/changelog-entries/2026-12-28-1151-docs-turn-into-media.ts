import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1151-docs-turn-into-media',
  date: '2026-12-28',
  title: {
    en: 'Docs: Turn into no longer removes images and files',
    es: 'Docs: Convertir en ya no borra imágenes ni archivos',
    pt: 'Docs: Transformar em não apaga mais imagens e arquivos',
  },
  items: [
    {
      product: 'docs',
      en: 'The block menu offered "Turn into" on images, files, videos, PDFs, bookmarks, embeds, columns and other blocks that are not text, and picking a type made the block disappear from the page. Those blocks no longer show "Turn into", in the menu or in its search. Text blocks still change type as before, and a table still turns into a database.',
      es: 'El menú del bloque ofrecía "Convertir en" en imágenes, archivos, videos, PDFs, marcadores, embeds, columnas y otros bloques que no son texto, y al elegir un tipo el bloque desaparecía de la página. Esos bloques ya no muestran "Convertir en", ni en el menú ni en su buscador. Los bloques de texto cambian de tipo como antes, y una tabla se sigue pasando a base de datos.',
      pt: 'O menu do bloco oferecia "Transformar em" em imagens, arquivos, vídeos, PDFs, marcadores, embeds, colunas e outros blocos que não são texto, e ao escolher um tipo o bloco sumia da página. Esses blocos não mostram mais "Transformar em", nem no menu nem na busca dele. Os blocos de texto mudam de tipo como antes, e uma tabela continua virando banco de dados.',
    },
  ],
} satisfies ChangelogEntry;
