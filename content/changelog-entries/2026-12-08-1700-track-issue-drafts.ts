import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-1700-track-issue-drafts',
  date: '2026-12-08',
  title: {
    en: 'Track: issue drafts on any device',
    es: 'Track: borradores de issues en cualquier dispositivo',
    pt: 'Track: rascunhos de issues em qualquer dispositivo',
  },
  items: [
    {
      product: 'track',
      en: 'Closing the new issue form with something written now saves a draft to your account, like in Linear. Drafts, in the Track sidebar, lists them for you in this workspace on any device; click one to finish it in the form. Creating the issue or discarding the draft takes it off the list. With an issue open or selected, Cmd+K › Save copy as draft keeps a copy of it to start a similar one later.',
      es: 'Cerrar el alta de un issue con algo escrito ahora guarda un borrador en tu cuenta, como en Linear. Borradores, en el menú lateral de Track, los lista para vos en este workspace desde cualquier dispositivo; hacé clic en uno para terminarlo en el alta. Crear el issue o descartar el borrador lo saca de la lista. Con un issue abierto o elegido, Cmd+K › Guardar copia como borrador guarda una copia para empezar uno parecido más tarde.',
      pt: 'Fechar a criação de um issue com algo escrito agora salva um rascunho na sua conta, como no Linear. Rascunhos, no menu lateral do Track, lista os seus neste workspace em qualquer dispositivo; clique em um para terminar na criação. Criar o issue ou descartar o rascunho o tira da lista. Com um issue aberto ou selecionado, Cmd+K › Salvar cópia como rascunho guarda uma cópia para começar um parecido depois.',
    },
  ],
} satisfies ChangelogEntry;
