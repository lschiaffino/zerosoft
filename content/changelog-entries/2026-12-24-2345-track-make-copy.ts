import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-2345-track-make-copy',
  date: '2026-12-24',
  title: {
    en: 'Track: make a copy of an issue',
    es: 'Track: hacer una copia de un issue',
    pt: 'Track: fazer uma cópia de um issue',
  },
  items: [
    {
      product: 'track',
      en: 'An issue can now be copied: "Make a copy…" in the issue\'s "…" menu and in ⌘K (on the issue or on a row of a list) opens the new issue form with the title, description, team, priority, assignee, labels, project and estimate of the original. You change what you need and create it. The copy does not take the due date, the cycle, the comments or the sub-issues, and nothing is created until you confirm.',
      es: 'Ahora se puede copiar un issue: "Hacer una copia…" en el menú "…" del issue y en ⌘K (sobre el issue o sobre una fila de una lista) abre el formulario de issue nuevo con el título, la descripción, el team, la prioridad, el asignado, los labels, el project y la estimación del original. Cambiás lo que haga falta y lo creás. La copia no lleva la fecha de entrega, el cycle, los comentarios ni los sub-issues, y no se crea nada hasta que confirmás.',
      pt: 'Agora dá para copiar um issue: "Fazer uma cópia…" no menu "…" do issue e no ⌘K (sobre o issue ou sobre uma linha de uma lista) abre o formulário de issue novo com o título, a descrição, o team, a prioridade, o responsável, os labels, o project e a estimativa do original. Você muda o que precisar e cria. A cópia não leva a data de entrega, o cycle, os comentários nem os sub-issues, e nada é criado até você confirmar.',
    },
  ],
} satisfies ChangelogEntry;
