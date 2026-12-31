import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-0440-agents-topic-plurals',
  date: '2026-12-27',
  title: {
    en: 'Agents: topics in Analytics no longer split singular and plural',
    es: 'Agents: los temas de Analítica ya no separan singular y plural',
    pt: 'Agents: os temas de Análises não separam mais singular e plural',
  },
  items: [
    {
      product: 'agents',
      en: 'In an agent’s Analytics tab, conversations about “devolución” and “devoluciones” (or “devolução” and “devoluções” in Portuguese) now count as one topic instead of two smaller ones, so the most asked-about subjects show their real size.',
      es: 'En la pestaña Analítica de un agente, las conversaciones sobre “devolución” y “devoluciones” (o “devolução” y “devoluções” en portugués) ahora cuentan como un solo tema en vez de dos más chicos, así los temas más consultados muestran su tamaño real.',
      pt: 'Na aba Análises de um agente, as conversas sobre “devolução” e “devoluções” (ou “devolución” e “devoluciones” em espanhol) agora contam como um só tema em vez de dois menores, assim os assuntos mais perguntados mostram o tamanho real.',
    },
  ],
} satisfies ChangelogEntry;
