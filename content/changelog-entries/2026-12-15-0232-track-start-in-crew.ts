import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-0232-track-start-in-crew',
  date: '2026-12-15',
  title: {
    en: 'Track: start a coding agent on an issue with Crew',
    es: 'Track: poné a un agente de código a trabajar en un issue con Crew',
    pt: 'Track: coloque um agente de código para trabalhar num issue com o Crew',
  },
  items: [
    {
      product: 'track',
      en: 'In the issue menu, Start in Crew opens a new Crew task with the identifier, title and description of the issue already filled in. The branch carries the identifier, and the pull request says Fixes with it, so the GitHub integration links the pull request and closes the issue when it merges. The issue shows a Crew section with each task, its live status, branch and pull request. It appears for people who have Crew.',
      es: 'En el menú del issue, Empezar en Crew abre una tarea nueva de Crew con el identificador, el título y la descripción del issue ya cargados. La rama lleva el identificador, y el pull request dice Fixes con él, así la integración de GitHub vincula el pull request y cierra el issue al mergear. El issue muestra una sección Crew con cada tarea, su estado en vivo, la rama y el pull request. Aparece para quienes tienen Crew.',
      pt: 'No menu do issue, Começar no Crew abre uma tarefa nova do Crew com o identificador, o título e a descrição do issue já preenchidos. O branch leva o identificador, e o pull request diz Fixes com ele, assim a integração do GitHub vincula o pull request e fecha o issue ao fazer merge. O issue mostra uma seção Crew com cada tarefa, o status ao vivo, o branch e o pull request. Aparece para quem tem o Crew.',
    },
  ],
} satisfies ChangelogEntry;
