import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-0800-crew-workspace-notify',
  date: '2026-12-25',
  title: {
    en: 'Crew: a notice when a workspace agent is waiting for you',
    es: 'Crew: un aviso cuando el agente de un workspace te espera',
    pt: 'Crew: um aviso quando o agente de um workspace está esperando você',
  },
  items: [
    {
      product: 'crew',
      en: 'If you are in another tab or another app when a workspace agent stops working and waits for you, or finishes, a notice reaches the suite inbox, and a browser notification too if you turned them on. It links to the workspace. You get one per workspace until you read it, and only if your Crew notices are set to ready or failed. Keep the Crew tab open in the background.',
      es: 'Si estás en otra pestaña o en otra app cuando el agente de un workspace deja de trabajar y te espera, o termina, te llega un aviso a la bandeja de la suite, y al navegador si prendiste los avisos. Lleva al workspace. Sale uno por workspace hasta que lo leas, y solo si tus avisos de Crew están en lista o falla. Dejá la pestaña de Crew abierta de fondo.',
      pt: 'Se você está em outra aba ou outro app quando o agente de um workspace para de trabalhar e espera você, ou termina, chega um aviso na caixa de entrada da suíte, e no navegador se você ativou os avisos. Ele leva ao workspace. Sai um por workspace até você ler, e só se seus avisos do Crew estão em pronta ou falha. Deixe a aba do Crew aberta em segundo plano.',
    },
  ],
} satisfies ChangelogEntry;
