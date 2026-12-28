import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-0900-crew-dialog-drag-select',
  date: '2026-12-27',
  title: {
    en: 'Crew: selecting text in a dialog no longer closes it',
    es: 'Crew: seleccionar texto en un diálogo ya no lo cierra',
    pt: 'Crew: selecionar texto em uma caixa de diálogo não a fecha mais',
  },
  items: [
    {
      product: 'crew',
      en: 'If you selected part of a prompt by dragging and let go of the mouse outside the dialog, the dialog closed and what you wrote was lost. Now only a click that starts and ends outside closes it. This covers the new task, new workspace and pull request dialogs.',
      es: 'Si seleccionabas parte de un pedido arrastrando y soltabas el mouse fuera del diálogo, se cerraba y perdías lo que habías escrito. Ahora solo lo cierra un clic que empieza y termina afuera. Vale para los diálogos de tarea nueva, workspace nuevo y pull request.',
      pt: 'Se você selecionava parte de um pedido arrastando e soltava o mouse fora da caixa de diálogo, ela fechava e você perdia o que tinha escrito. Agora só um clique que começa e termina fora a fecha. Vale para as caixas de nova tarefa, novo workspace e pull request.',
    },
  ],
} satisfies ChangelogEntry;
