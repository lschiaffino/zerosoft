import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-hiring-upcoming-interviews',
  date: '2026-12-06',
  title: {
    en: 'Hiring: upcoming interviews on the home page',
    es: 'Hiring: próximas entrevistas en el inicio',
    pt: 'Hiring: próximas entrevistas no início',
  },
  items: [
    {
      product: 'hiring',
      en: 'The Hiring home page lists the interviews candidates have booked, soonest first: when, who, for which job and stage, who hosts it, and a Join button for the call. You see the interviews for candidates you can see: everything if you are an admin, your jobs if you are the recruiter or hiring manager, and the candidates you were asked to evaluate if you are an interviewer.',
      es: 'El inicio de Hiring lista las entrevistas que reservaron los candidatos, de la más cercana a la más lejana: cuándo, con quién, para qué puesto y etapa, quién la conduce y un botón Unirse para la llamada. Ves las entrevistas de los candidatos que podés ver: todo si sos admin, tus puestos si sos recruiter o hiring manager, y los candidatos que te pidieron evaluar si sos entrevistador.',
      pt: 'O início do Hiring lista as entrevistas que os candidatos marcaram, da mais próxima à mais distante: quando, com quem, para qual vaga e etapa, quem conduz e um botão Entrar para a chamada. Você vê as entrevistas dos candidatos que pode ver: tudo se for admin, suas vagas se for recrutador ou hiring manager, e os candidatos que pediram para você avaliar se for entrevistador.',
    },
  ],
} satisfies ChangelogEntry;
