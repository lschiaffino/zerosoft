import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-1437-track-project-labels-team',
  date: '2026-12-11',
  title: {
    en: 'Track: project labels per team, and filter and group projects by label',
    es: 'Track: labels de project por team, y filtrar y agrupar projects por label',
    pt: 'Track: labels de project por time, e filtrar e agrupar projects por label',
  },
  items: [
    {
      product: 'track',
      en: 'The labels picker on a project shows the workspace labels and the labels of its lead team, grouped by where they come from. Labels of other teams no longer show up there. If the project gets another lead team, or none, the labels of the previous team are removed.',
      es: 'El selector de labels de un project muestra los labels del workspace y los de su team líder, agrupados según de dónde vienen. Los labels de otros teams ya no aparecen ahí. Si el project pasa a otro team líder, o a ninguno, se quitan los labels del team anterior.',
      pt: 'O seletor de labels de um project mostra os labels do workspace e os do seu time líder, agrupados pela origem. Os labels de outros times não aparecem mais ali. Se o project passa para outro time líder, ou para nenhum, os labels do time anterior são removidos.',
    },
    {
      product: 'track',
      en: 'The project list has a Label filter (also with F) and a Group by label option in Display. A project with several labels shows up under each of them, and the ones without labels go last.',
      es: 'La lista de projects tiene un filtro de Label (también con F) y la opción Agrupar por label en Display. Un project con varios labels aparece en cada uno, y los que no tienen van al final.',
      pt: 'A lista de projects tem um filtro de Label (também com F) e a opção Agrupar por label em Display. Um project com vários labels aparece em cada um, e os sem labels ficam no fim.',
    },
  ],
} satisfies ChangelogEntry;
