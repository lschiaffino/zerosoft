import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-0322-track-pr-merge',
  date: '2026-12-17',
  title: {
    en: 'Track: merge a pull request from the issue',
    es: 'Track: mergear un pull request desde el issue',
    pt: 'Track: fazer merge de um pull request pelo issue',
  },
  items: [
    {
      product: 'track',
      en: 'The pull request review now has a merge button. Choose how to merge (merge commit, squash or rebase, only the ones the repository allows), confirm, and it merges on GitHub with your GitHub account in Fleet. The choice is remembered in this browser. It only merges the version you reviewed: if someone pushed in the meantime, it asks you to open the review again. A branch with conflicts or a draft says so instead of showing the button. The issue moves when GitHub reports the merge, with the same project rules as a merge made on GitHub. Merging needs a token with Contents write access.',
      es: 'La revisión de un pull request ahora tiene un botón para mergear. Elegís cómo (commit de merge, squash o rebase, solo las que permite el repositorio), confirmás y se mergea en GitHub con tu cuenta de GitHub en Fleet. La elección queda guardada en este navegador. Solo mergea la versión que revisaste: si alguien subió cambios mientras tanto, te pide abrir la revisión de nuevo. Una rama con conflictos o un borrador lo dicen en lugar de mostrar el botón. El issue se mueve cuando GitHub avisa del merge, con las mismas reglas del proyecto que un merge hecho en GitHub. Para mergear, el token necesita escritura en Contents.',
      pt: 'A revisão de um pull request agora tem um botão de merge. Você escolhe como (commit de merge, squash ou rebase, só as que o repositório permite), confirma e o merge é feito no GitHub com a sua conta do GitHub no Fleet. A escolha fica salva neste navegador. Só faz o merge da versão que você revisou: se alguém enviou mudanças nesse meio-tempo, pede para abrir a revisão de novo. Um branch com conflitos ou um rascunho avisam em vez de mostrar o botão. O issue se move quando o GitHub avisa do merge, com as mesmas regras do projeto de um merge feito no GitHub. Para o merge, o token precisa de escrita em Contents.',
    },
  ],
} satisfies ChangelogEntry;
