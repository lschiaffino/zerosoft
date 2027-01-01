import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-2310-track-template-sub-issue-status',
  date: '2027-01-01',
  title: {
    en: 'Track: sub-issues in a template can start in a status',
    es: 'Track: los sub-issues de una plantilla pueden arrancar en un estado',
    pt: 'Track: os sub-issues de um template podem começar em um status',
  },
  items: [
    {
      product: 'track',
      en: 'Each sub-issue in an issue template now has a Status next to priority and assignee. When you create an issue with the template, that sub-issue starts in the status you picked, and the rest start in the team\'s default status, like before. If the status is deleted later, the sub-issue is still created in the default status. Importing templates from Linear brings each sub-issue\'s status too, matched by name.',
      es: 'Cada sub-issue de una plantilla de issue ahora tiene Estado al lado de prioridad y asignado. Cuando creás un issue con la plantilla, ese sub-issue arranca en el estado que elegiste, y los demás en el estado por defecto del team, como antes. Si después se borra el estado, el sub-issue igual se crea en el estado por defecto. Al importar plantillas de Linear también viene el estado de cada sub-issue, por nombre.',
      pt: 'Cada sub-issue de um template de issue agora tem Status ao lado de prioridade e responsável. Quando você cria um issue com o template, esse sub-issue começa no status escolhido, e os outros no status padrão do time, como antes. Se o status for excluído depois, o sub-issue continua sendo criado no status padrão. Ao importar templates do Linear, o status de cada sub-issue também vem, pelo nome.',
    },
  ],
} satisfies ChangelogEntry;
