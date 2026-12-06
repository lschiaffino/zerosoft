import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-hiring-job-duplicate',
  date: '2026-12-06',
  title: {
    en: 'Hiring: duplicate a job',
    es: 'Hiring: duplicá un puesto',
    pt: 'Hiring: duplique uma vaga',
  },
  items: [
    {
      product: 'hiring',
      en: 'In the job editor, Duplicate makes a new draft with the same details, salary, description, application form, pipeline stages with their scorecards and interview kits, and hiring team. You pick the title of the copy. Candidates stay on the original job, and if your workspace asks for approvals, the copy goes through its own.',
      es: 'En el editor del puesto, Duplicar crea un borrador nuevo con los mismos detalles, salario, descripción, formulario, etapas del pipeline con sus scorecards y kits de entrevista, y equipo. Elegís el título de la copia. Los candidatos se quedan en el puesto original y, si tu workspace pide aprobaciones, la copia pasa por las suyas.',
      pt: 'No editor da vaga, Duplicar cria um rascunho novo com os mesmos detalhes, salário, descrição, formulário, etapas do pipeline com scorecards e kits de entrevista, e time. Você escolhe o título da cópia. Os candidatos ficam na vaga original e, se o seu workspace pede aprovações, a cópia passa pelas dela.',
    },
  ],
} satisfies ChangelogEntry;
