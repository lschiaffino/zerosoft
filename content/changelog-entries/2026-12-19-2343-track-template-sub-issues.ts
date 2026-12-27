import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-2343-track-template-sub-issues',
  date: '2026-12-19',
  title: {
    en: 'Track: issue templates with sub-issues',
    es: 'Track: plantillas de issue con sub-issues',
    pt: 'Track: templates de issue com sub-issues',
  },
  items: [
    {
      product: 'track',
      en: 'An issue template can now carry sub-issues, as in Linear: in the team settings, under Templates, add each sub-issue with its title, priority and assignee. When you create an issue with that template, quick create lists the sub-issues it will add, and they are created under the new issue, in the same project, cycle and milestone. Request forms do not create sub-issues.',
      es: 'Una plantilla de issue ahora puede traer sub-issues, como en Linear: en los ajustes del team, en Plantillas, agregá cada sub-issue con su título, prioridad y asignado. Al crear un issue con esa plantilla, el alta rápida muestra los sub-issues que va a sumar, y se crean debajo del issue nuevo, en el mismo project, cycle y milestone. Los formularios de pedidos no crean sub-issues.',
      pt: 'Um template de issue agora pode trazer sub-issues, como no Linear: nas configurações do team, em Templates, adicione cada sub-issue com título, prioridade e responsável. Ao criar um issue com esse template, a criação rápida mostra os sub-issues que vai adicionar, e eles são criados abaixo do issue novo, no mesmo project, cycle e milestone. Os formulários de pedidos não criam sub-issues.',
    },
  ],
} satisfies ChangelogEntry;
