import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-0343-track-flow-documents',
  date: '2026-12-11',
  title: {
    en: 'Flow: write to Track project and initiative documents',
    es: 'Flow: escribir en documentos de proyectos e iniciativas de Track',
    pt: 'Flow: escrever em documentos de projetos e iniciativas do Track',
  },
  items: [
    {
      product: 'flow',
      en: 'New step "Track: write to a document". Pick a project or an initiative (by ID or a variable such as the one a project event brings), a document title and Markdown content. If the project already has a document with that title, the step adds the content at the end or replaces it; if not, it creates the page in Docs and adds it to the project. It runs with the access of the person who created the flow, like the Docs steps.',
      es: 'Nuevo paso "Track: escribir en un documento". Elegí un proyecto o una iniciativa (por ID o con una variable, como la que trae un evento de proyecto), un título de documento y contenido en Markdown. Si el proyecto ya tiene un documento con ese título, el paso agrega el contenido al final o lo reemplaza; si no, crea la página en Docs y la suma al proyecto. Corre con el acceso de quien creó el flow, como los pasos de Docs.',
      pt: 'Novo passo "Track: escrever em um documento". Escolha um projeto ou uma iniciativa (por ID ou com uma variável, como a que um evento de projeto traz), um título de documento e conteúdo em Markdown. Se o projeto já tem um documento com esse título, o passo adiciona o conteúdo no final ou o substitui; se não, cria a página no Docs e a adiciona ao projeto. Roda com o acesso de quem criou o flow, como os passos do Docs.',
    },
  ],
} satisfies ChangelogEntry;
