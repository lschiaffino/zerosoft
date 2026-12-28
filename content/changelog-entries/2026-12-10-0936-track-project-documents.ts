import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-0936-track-project-documents',
  date: '2026-12-10',
  title: {
    en: 'Track: documents in projects and initiatives',
    es: 'Track: documentos en projects e iniciativas',
    pt: 'Track: documentos em projects e iniciativas',
  },
  items: [
    {
      product: 'track',
      en: 'Projects and initiatives have a Documents section, like in Linear. New document creates a page in Docs and opens it; Add existing searches your Docs pages by title. Removing a document takes it off the list and leaves the page in Docs. Each person only sees the documents they can open in Docs.',
      es: 'Los projects y las iniciativas tienen una sección Documentos, como en Linear. Nuevo documento crea una página en Docs y la abre; Agregar existente busca tus páginas de Docs por título. Quitar un documento lo saca de la lista y la página queda en Docs. Cada persona ve solo los documentos que puede abrir en Docs.',
      pt: 'Os projects e as iniciativas têm uma seção Documentos, como no Linear. Novo documento cria uma página no Docs e a abre; Adicionar existente busca suas páginas do Docs pelo título. Remover um documento o tira da lista e a página fica no Docs. Cada pessoa vê só os documentos que pode abrir no Docs.',
    },
    {
      product: 'track',
      en: 'Type [[ in an issue, a comment or a project description to link a Docs page by its title, or to create a new one. A page created from a project description goes to that project’s documents. Linear documents now import into the documents of their project or initiative.',
      es: 'Escribí [[ en un issue, un comentario o la descripción de un project para enlazar una página de Docs por su título, o para crear una nueva. Una página creada desde la descripción de un project queda en los documentos de ese project. Los documentos de Linear ahora se importan a los documentos de su project o iniciativa.',
      pt: 'Digite [[ em um issue, um comentário ou a descrição de um project para vincular uma página do Docs pelo título, ou para criar uma nova. Uma página criada a partir da descrição de um project fica nos documentos desse project. Os documentos do Linear agora são importados para os documentos do seu project ou iniciativa.',
    },
  ],
} satisfies ChangelogEntry;
