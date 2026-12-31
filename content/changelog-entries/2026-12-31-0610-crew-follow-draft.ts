import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-0610-crew-follow-draft',
  date: '2026-12-31',
  title: {
    en: 'Crew: a follow-up you started writing is still there when you come back',
    es: 'Crew: el seguimiento que empezaste a escribir sigue ahí cuando volvés',
    pt: 'Crew: o acompanhamento que você começou a escrever continua lá quando você volta',
  },
  items: [
    {
      product: 'crew',
      en: 'Going to another task, back to the list or reloading the page no longer throws away what you typed in a task\'s follow-up box. It stays in this browser until you send it or clear it, the same as your notes on the diff. Each task keeps its own.',
      es: 'Pasar a otra tarea, volver a la lista o recargar la página ya no tira lo que escribiste en el cuadro de seguimiento de una tarea. Queda en este navegador hasta que lo mandás o lo borrás, igual que tus notas en el diff. Cada tarea tiene el suyo.',
      pt: 'Ir para outra tarefa, voltar para a lista ou recarregar a página não descarta mais o que você escreveu na caixa de acompanhamento de uma tarefa. Fica neste navegador até você enviar ou apagar, igual às suas notas no diff. Cada tarefa tem o seu.',
    },
  ],
} satisfies ChangelogEntry;
