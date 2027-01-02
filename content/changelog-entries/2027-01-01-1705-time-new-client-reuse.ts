import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-1705-time-new-client-reuse',
  date: '2027-01-01',
  title: {
    en: 'Time: a new client with an existing name uses that client',
    es: 'Time: un cliente nuevo con un nombre que ya existe usa ese cliente',
    pt: 'Time: um cliente novo com um nome que já existe usa esse cliente',
  },
  items: [
    {
      product: 'time',
      en: 'When you create a project and type a new client whose name already exists, the project goes to that client instead of stopping with an error. If the name belongs to an archived client, the form says so. And if saving the project fails, the client you just created stays selected, so trying again saves the project with it.',
      es: 'Al crear un proyecto con un cliente nuevo cuyo nombre ya existe, el proyecto queda con ese cliente en vez de frenar con un error. Si el nombre es de un cliente archivado, el formulario lo avisa. Y si falla el guardado del proyecto, el cliente recién creado queda elegido, así el reintento guarda el proyecto con él.',
      pt: 'Ao criar um projeto com um cliente novo cujo nome já existe, o projeto fica com esse cliente em vez de parar com um erro. Se o nome é de um cliente arquivado, o formulário avisa. E se falhar ao salvar o projeto, o cliente recém-criado fica selecionado, assim a nova tentativa salva o projeto com ele.',
    },
  ],
} satisfies ChangelogEntry;
