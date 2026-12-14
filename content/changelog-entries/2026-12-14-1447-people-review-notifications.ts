import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-1447-people-review-notifications',
  date: '2026-12-14',
  title: {
    en: 'People: notifications when reviews are done',
    es: 'People: avisos cuando se completan las evaluaciones',
    pt: 'People: avisos quando as avaliações são concluídas',
  },
  items: [
    {
      product: 'people',
      en: 'When someone submits their self review, the manager who reviews them gets a notification in the app and by email, with a link to the cycle, like BambooHR. When the last review of a cycle is submitted, HR gets a notification. When HR closes the cycle, everyone with a manager review is told they can read it now.',
      es: 'Cuando alguien envía su autoevaluación, el manager que lo evalúa recibe un aviso en la app y por email, con el link al ciclo, como en BambooHR. Cuando se envía la última evaluación de un ciclo, HR recibe un aviso. Cuando HR cierra el ciclo, cada persona con evaluación del manager se entera de que ya la puede leer.',
      pt: 'Quando alguém envia a autoavaliação, o gestor que avalia essa pessoa recebe um aviso no app e por email, com o link para o ciclo, como no BambooHR. Quando a última avaliação de um ciclo é enviada, o RH recebe um aviso. Quando o RH encerra o ciclo, cada pessoa com avaliação do gestor fica sabendo que já pode lê-la.',
    },
  ],
} satisfies ChangelogEntry;
