import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-0800-track-copy-sub-issues',
  date: '2026-12-25',
  title: {
    en: 'Track: copy an issue with its sub-issues',
    es: 'Track: copiar un issue con sus sub-issues',
    pt: 'Track: copiar um issue com os seus sub-issues',
  },
  items: [
    {
      product: 'track',
      en: 'When you make a copy of an issue that has sub-issues, the form now offers "Also copy its sub-issues". If you tick it, each direct sub-issue is copied under the new issue with its title, description, priority, estimate, labels and assignee. Dates and comments are not copied, and the original keeps its own sub-issues.',
      es: 'Cuando hacés una copia de un issue que tiene sub-issues, el formulario ahora ofrece "Copiar también sus sub-issues". Si lo marcás, cada sub-issue directo se copia debajo del issue nuevo con su título, descripción, prioridad, estimación, labels y asignado. Las fechas y los comentarios no se copian, y el original conserva sus sub-issues.',
      pt: 'Quando você faz uma cópia de um issue que tem sub-issues, o formulário agora oferece "Copiar também os seus sub-issues". Se você marcar, cada sub-issue direto é copiado abaixo do issue novo com título, descrição, prioridade, estimativa, labels e responsável. As datas e os comentários não são copiados, e o original mantém os seus sub-issues.',
    },
    {
      product: 'track',
      en: 'Inside a cycle, the sidebar now highlights only that team\'s "Cycles", not the general "Cycles" entry as well.',
      es: 'Dentro de un cycle, el sidebar ahora marca solo "Cycles" de ese team, y no también la entrada general "Cycles".',
      pt: 'Dentro de um cycle, a barra lateral agora destaca só "Cycles" desse team, e não também a entrada geral "Cycles".',
    },
  ],
} satisfies ChangelogEntry;
