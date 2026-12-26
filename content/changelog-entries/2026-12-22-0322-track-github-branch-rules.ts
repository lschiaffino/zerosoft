import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-0322-track-github-branch-rules',
  date: '2026-12-22',
  title: {
    en: 'Track: GitHub rules by target branch and for approved pull requests',
    es: 'Track: reglas de GitHub por rama destino y para pull requests aprobados',
    pt: 'Track: regras do GitHub por branch de destino e para pull requests aprovados',
  },
  items: [
    {
      product: 'track',
      en: 'The GitHub automations of each team, in Track settings › GitHub, work more like Linear. A new step, PR approved, moves the issues a pull request closes when someone with access to the repository approves it, for example to Ready to merge. Rules by target branch set other statuses for pull requests into a branch, like staging or release/*: merging into staging can move the issue to In QA, and merging into main then closes it. The first branch rule that matches replaces the team rules for that pull request.',
      es: 'Las automatizaciones de GitHub de cada equipo, en Ajustes de Track › GitHub, funcionan más como en Linear. Un paso nuevo, PR aprobado, mueve los issues que cierra un pull request cuando alguien con acceso al repositorio lo aprueba, por ejemplo a Listo para mergear. Las reglas por rama destino eligen otros status para los pull requests a una rama, como staging o release/*: mergear a staging puede pasar el issue a En QA, y mergear después a main lo cierra. La primera regla de rama que coincide reemplaza a las del equipo para ese pull request.',
      pt: 'As automações do GitHub de cada equipe, em Configurações do Track › GitHub, funcionam mais como no Linear. Um passo novo, PR aprovado, move os issues que um pull request fecha quando alguém com acesso ao repositório o aprova, por exemplo para Pronto para merge. As regras por branch de destino escolhem outros status para os pull requests para um branch, como staging ou release/*: fazer merge em staging pode passar o issue para Em QA, e o merge depois em main o fecha. A primeira regra de branch que coincide substitui as da equipe para esse pull request.',
    },
  ],
} satisfies ChangelogEntry;
