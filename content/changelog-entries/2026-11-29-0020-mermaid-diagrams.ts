import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-mermaid-diagrams',
  date: '2026-11-29',
  title: {
    en: 'Track and Docs: Mermaid diagrams',
    es: 'Track y Docs: diagramas Mermaid',
    pt: 'Track e Docs: diagramas Mermaid',
  },
  items: [
    {
      product: 'track',
      en: 'A Mermaid code block (```mermaid) now shows its diagram: in issue and project descriptions (below the code while you edit), in comments and in project and initiative updates. Diagrams are drawn in your browser and shown as an image, so the text of a diagram cannot run scripts or load images or other files from the web; diagrams that would, and types or options that aren\'t drawn here (like images, icons or @{…} shapes), show as code with a note. If a diagram has a syntax error, you see the code and a note.',
      es: 'Un bloque de código en Mermaid (```mermaid) ahora muestra su diagrama: en descripciones de issues y projects (debajo del código mientras editás), en comentarios y en updates de projects e iniciativas. Los diagramas se dibujan en tu navegador y se muestran como una imagen, así el texto de un diagrama no puede correr scripts ni cargar imágenes u otros archivos de la web; los que lo harían, y los tipos u opciones que acá no se dibujan (como imágenes, íconos o formas con @{…}), se ven como código con un aviso. Si tiene un error de sintaxis, ves el código y un aviso.',
      pt: 'Um bloco de código em Mermaid (```mermaid) agora mostra seu diagrama: em descrições de issues e projects (abaixo do código enquanto você edita), em comentários e em updates de projects e iniciativas. Os diagramas são desenhados no seu navegador e mostrados como uma imagem, então o texto de um diagrama não pode rodar scripts nem carregar imagens ou outros arquivos da web; os que fariam isso, e os tipos ou opções que aqui não são desenhados (como imagens, ícones ou formas com @{…}), aparecem como código com um aviso. Se tiver um erro de sintaxe, você vê o código e um aviso.',
    },
    {
      product: 'docs',
      en: 'A code block set to Mermaid shows its diagram below the code while you edit, and in place of the code on shared and help center pages.',
      es: 'Un bloque de código en Mermaid muestra su diagrama debajo del código mientras editás, y en lugar del código en las páginas compartidas y del centro de ayuda.',
      pt: 'Um bloco de código em Mermaid mostra seu diagrama abaixo do código enquanto você edita, e no lugar do código nas páginas compartilhadas e da central de ajuda.',
    },
  ],
} satisfies ChangelogEntry;
