import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-1945-track-convert-issue-to-project',
  date: '2026-12-18',
  title: {
    en: 'Track: convert an issue into a project',
    es: 'Track: convertir un issue en project',
    pt: 'Track: converter um issue em project',
  },
  items: [
    {
      product: 'track',
      en: 'An issue that grew too big can become a project, as in Linear: Convert to project, in the issue menu or in ⌘K. The new project takes the title, the description, the priority, the start and due dates and the team of the issue, with the assignee as lead. The issue and its sub-issues move into the project as separate issues, each change shows in their activity, and the project history says which issue it came from. The project page opens right after.',
      es: 'Un issue que creció demasiado puede pasar a ser un project, como en Linear: Convertir en project, en el menú del issue o en ⌘K. El project nuevo toma el título, la descripción, la prioridad, las fechas de inicio y vencimiento y el team del issue, con el responsable como lead. El issue y sus sub-issues pasan al project como issues sueltos, cada cambio queda en su actividad, y el historial del project dice de qué issue salió. Después se abre la página del project.',
      pt: 'Um issue que cresceu demais pode virar um project, como no Linear: Converter em project, no menu do issue ou no ⌘K. O project novo leva o título, a descrição, a prioridade, as datas de início e de vencimento e o team do issue, com o responsável como lead. O issue e os sub-issues vão para o project como issues soltos, cada mudança fica na atividade deles, e o histórico do project diz de qual issue ele veio. Depois a página do project abre.',
    },
  ],
} satisfies ChangelogEntry;
