import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-1342-track-pr-apply-suggestion',
  date: '2026-12-17',
  title: {
    en: 'Track: commit a suggested change from the pull request review',
    es: 'Track: aplicar un cambio sugerido desde la revisión del pull request',
    pt: 'Track: aplicar uma mudança sugerida pela revisão do pull request',
  },
  items: [
    {
      product: 'track',
      en: 'A line comment with a suggested change now has a Commit suggestion button in the pull request review. After you confirm, Track commits the change to the pull request branch with your GitHub account in Fleet, resolves the conversation and loads the new diff. It only commits on the version you reviewed: if someone pushed in the meantime, or the lines changed, it asks you to open the review again. Comments with more than one suggestion, files over 1 MB and comments on removed lines are applied on GitHub. Committing needs a token with Contents write access on the branch.',
      es: 'Un comentario en una línea con un cambio sugerido ahora tiene el botón Aplicar sugerencia en la revisión del pull request. Al confirmar, Track hace el commit del cambio en la rama del pull request con tu cuenta de GitHub en Fleet, resuelve la conversación y trae el diff nuevo. Solo aplica sobre la versión que revisaste: si alguien subió cambios mientras tanto, o las líneas cambiaron, te pide abrir la revisión de nuevo. Los comentarios con más de una sugerencia, los archivos de más de 1 MB y los comentarios sobre líneas quitadas se aplican en GitHub. Para aplicar, el token necesita escritura en Contents de la rama.',
      pt: 'Um comentário numa linha com uma mudança sugerida agora tem o botão Aplicar sugestão na revisão do pull request. Ao confirmar, o Track faz o commit da mudança no branch do pull request com a sua conta do GitHub no Fleet, resolve a conversa e carrega o diff novo. Só aplica sobre a versão que você revisou: se alguém enviou mudanças nesse meio-tempo, ou as linhas mudaram, pede para abrir a revisão de novo. Comentários com mais de uma sugestão, arquivos com mais de 1 MB e comentários em linhas removidas são aplicados no GitHub. Para aplicar, o token precisa de escrita em Contents no branch.',
    },
  ],
} satisfies ChangelogEntry;
