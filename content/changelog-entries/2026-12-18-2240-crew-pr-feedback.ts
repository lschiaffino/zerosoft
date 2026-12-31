import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-2240-crew-pr-feedback',
  date: '2026-12-18',
  title: {
    en: 'Crew: failing checks and PR comments go back to the agent',
    es: 'Crew: los checks en rojo y los comentarios del PR vuelven al agente',
    pt: 'Crew: checks falhando e comentários do PR voltam para o agente',
  },
  items: [
    {
      product: 'crew',
      en: 'When a task has a pull request, the follow-up box has a From the pull request section. Get checks and comments reads the failing GitHub Actions jobs (with the last lines of their log and the step that failed), other failing checks such as a preview deploy, and the comments on the PR: on lines of code, in reviews and in the conversation. Everything starts ticked; untick what you do not want and send it, with or without text. The agent continues on the same branch, and the request tells it this text comes from GitHub and is only for fixing the code. Crew reads the PR with your GitHub token only when you ask and saves nothing until you send. Your token needs read access to Actions, Commit statuses, Pull requests and Issues.',
      es: 'Cuando una tarea tiene pull request, el cuadro de seguimiento suma la sección Del pull request. Traer checks y comentarios lee los jobs de GitHub Actions que fallaron (con las últimas líneas del log y el paso que falló), otros checks en rojo como un deploy de preview, y los comentarios del PR: en líneas del código, en reviews y en la conversación. Todo arranca tildado; destildá lo que no quieras y mandalo, con o sin texto. El agente sigue en la misma rama, y el pedido le avisa que ese texto viene de GitHub y que lo use solo para arreglar el código. Crew lee el PR con tu token de GitHub solo cuando lo pedís y no guarda nada hasta que mandás. Tu token necesita lectura en Actions, Commit statuses, Pull requests e Issues.',
      pt: 'Quando uma tarefa tem pull request, a caixa de acompanhamento ganha a seção Do pull request. Trazer checks e comentários lê os jobs do GitHub Actions que falharam (com as últimas linhas do log e o passo que falhou), outros checks falhando como um deploy de preview, e os comentários do PR: em linhas do código, em reviews e na conversa. Tudo começa marcado; desmarque o que não quiser e mande, com ou sem texto. O agente continua no mesmo branch, e o pedido avisa que esse texto vem do GitHub e serve só para corrigir o código. O Crew lê o PR com o seu token do GitHub só quando você pede e não salva nada até você mandar. Seu token precisa de leitura em Actions, Commit statuses, Pull requests e Issues.',
    },
  ],
} satisfies ChangelogEntry;
