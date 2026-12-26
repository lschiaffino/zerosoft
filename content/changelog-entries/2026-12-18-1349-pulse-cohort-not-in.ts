import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-1349-pulse-cohort-not-in',
  date: '2026-12-18',
  title: {
    en: 'Pulse: leave a cohort out of an insight',
    es: 'Pulse: dejar una cohorte afuera de un insight',
    pt: 'Pulse: deixar uma coorte de fora de um insight',
  },
  items: [
    {
      product: 'pulse',
      en: 'The cohort filter of trends, funnels, retention, stickiness and lifecycle insights now has a condition next to it: In keeps only the people of the cohort, as before, and Not in counts everyone except them, for example to leave your own team or your test accounts out of a funnel. The condition is saved with the insight and works over the API with cohortNegate. A cohort set on a dashboard replaces the one of each insight and always counts as In.',
      es: 'El filtro de cohorte de los insights de tendencias, embudos, retención, stickiness y lifecycle ahora tiene una condición al lado: En deja solo a la gente de la cohorte, como hasta ahora, y Fuera de cuenta a todos menos a ella, por ejemplo para sacar de un embudo a tu propio equipo o a tus cuentas de prueba. La condición se guarda con el insight y anda por la API con cohortNegate. Una cohorte puesta en un tablero reemplaza la de cada insight y siempre cuenta como En.',
      pt: 'O filtro de coorte dos insights de tendências, funis, retenção, stickiness e lifecycle agora tem uma condição ao lado: Em deixa só as pessoas da coorte, como antes, e Fora de conta todo mundo menos elas, por exemplo para tirar de um funil a sua própria equipe ou as suas contas de teste. A condição fica salva com o insight e funciona pela API com cohortNegate. Uma coorte definida num painel substitui a de cada insight e sempre conta como Em.',
    },
  ],
} satisfies ChangelogEntry;
