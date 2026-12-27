import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-0044-lines-open-instant',
  date: '2026-12-16',
  title: {
    en: 'Lines: chats open without reloading the page',
    es: 'Lines: los chats se abren sin recargar la página',
    pt: 'Lines: as conversas abrem sem recarregar a página',
  },
  items: [
    {
      product: 'groups',
      en: 'Opening a chat from the list no longer loads a new page: the chat is built right there, like in Inbox. A chat you already opened in this tab shows up at once with what you saw last and catches up a moment later. The link, back and forward keep working. On computers, resting the mouse on a chat starts loading it before you click.',
      es: 'Abrir un chat desde la lista ya no carga una página nueva: el chat se arma ahí mismo, como en Inbox. Un chat que ya abriste en esta pestaña aparece en el acto con lo último que viste y se pone al día un momento después. El link, atrás y adelante siguen andando. En la computadora, apoyar el mouse sobre un chat empieza a cargarlo antes del clic.',
      pt: 'Abrir uma conversa pela lista não carrega mais uma página nova: a conversa é montada ali mesmo, como no Inbox. Uma conversa que você já abriu nesta aba aparece na hora com o que você viu por último e se atualiza um instante depois. O link, voltar e avançar continuam funcionando. No computador, apoiar o mouse sobre uma conversa já começa a carregá-la antes do clique.',
    },
  ],
} satisfies ChangelogEntry;
