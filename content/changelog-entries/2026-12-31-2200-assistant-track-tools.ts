import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-2200-assistant-track-tools',
  date: '2026-12-31',
  title: {
    en: 'The assistant counts, reads and updates your Track issues',
    es: 'El asistente cuenta, lee y actualiza tus issues de Track',
    pt: 'O assistente conta, lê e atualiza suas issues do Track',
  },
  items: [
    {
      product: 'track',
      en: 'Ask the assistant how many issues a team has open, which urgent ones are assigned to you or what is due this week: it answers with the real totals, per status, from the issues you can see. It also opens one issue with its sub-issues and latest comments, shows a team\'s cycles, and prepares changes (status, priority, assignee, due date, title) or a comment for you to confirm.',
      es: 'Preguntale al asistente cuántos issues abiertos tiene un team, cuáles urgentes tenés asignados o qué vence esta semana: te contesta con los totales reales, por status, de los issues que podés ver. También abre un issue con sus sub-issues y los últimos comentarios, muestra los cycles de un team y prepara cambios (status, prioridad, responsable, fecha, título) o un comentario para que confirmes.',
      pt: 'Pergunte ao assistente quantas issues abertas um time tem, quais urgentes estão com você ou o que vence nesta semana: ele responde com os totais reais, por status, das issues que você pode ver. Ele também abre uma issue com suas sub-issues e os últimos comentários, mostra os ciclos de um time e prepara mudanças (status, prioridade, responsável, data, título) ou um comentário para você confirmar.',
    },
  ],
} satisfies ChangelogEntry;
