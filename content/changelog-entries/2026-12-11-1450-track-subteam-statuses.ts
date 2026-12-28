import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-1450-track-subteam-statuses',
  date: '2026-12-11',
  title: {
    en: 'Track: sub-teams that inherit project statuses from their parent team',
    es: 'Track: sub-teams que heredan los estados de project de su team padre',
    pt: 'Track: sub-times que herdam os status de project do time pai',
  },
  items: [
    {
      product: 'track',
      en: 'In a team settings, General, a team owner or workspace admin can pick a parent team, which makes it a sub-team. A sub-team can have its own sub-teams, and a team cannot hang from one of its own sub-teams.',
      es: 'En los ajustes de un team, General, un dueño del team o un admin del workspace puede elegir un team padre, y así lo vuelve un sub-team. Un sub-team puede tener sus propios sub-teams, y un team no puede colgar de uno de sus sub-teams.',
      pt: 'Nas configurações de um time, Geral, um dono do time ou um admin do workspace pode escolher um time pai, e assim ele vira um sub-time. Um sub-time pode ter seus próprios sub-times, e um time não pode ficar sob um dos seus sub-times.',
    },
    {
      product: 'track',
      en: 'A sub-team without its own project statuses uses the ones of its closest parent team that has them, or the workspace ones. Settings, Project statuses shows where each team gets its statuses from. Giving a sub-team its own statuses starts from the ones it inherited, and its projects keep the status with the same name. Projects led by a sub-team are also offered the labels of its parent teams.',
      es: 'Un sub-team sin estados de project propios usa los de su team padre más cercano que los tenga, o los del workspace. Ajustes, Estados de project muestra de dónde salen los estados de cada team. Al darle estados propios a un sub-team se parte de los que heredaba, y sus projects mantienen el estado con el mismo nombre. Los projects que lidera un sub-team también ofrecen los labels de sus teams padre.',
      pt: 'Um sub-time sem status de project próprios usa os do time pai mais próximo que os tenha, ou os do workspace. Configurações, Status de project mostra de onde vêm os status de cada time. Ao dar status próprios a um sub-time, ele parte dos que herdava, e seus projects mantêm o status com o mesmo nome. Os projects liderados por um sub-time também oferecem os labels dos times pai.',
    },
  ],
} satisfies ChangelogEntry;
