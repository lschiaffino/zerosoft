import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-1218-hiring-note-mentions',
  date: '2026-12-22',
  title: {
    en: 'Hiring: mention teammates in candidate notes',
    es: 'Hiring: mencioná a tu equipo en las notas del candidato',
    pt: 'Hiring: mencione o time nas notas do candidato',
  },
  items: [
    {
      product: 'hiring',
      en: 'Under the note box in a candidate profile there is now a row with the people who can see that application (recruiters, hiring managers and assigned interviewers). Click a name or type @Name and they get a notification that opens the candidate. Only people who already see the application can be mentioned, so nothing about a candidate reaches someone who should not have it.',
      es: 'Debajo de la caja de notas del perfil de un candidato hay una fila con las personas que ven esa postulación (recruiters, hiring managers y entrevistadores asignados). Tocá un nombre o escribí @Nombre y recibe un aviso que abre al candidato. Solo se puede mencionar a quien ya ve la postulación, así que nada de un candidato llega a quien no debe tenerlo.',
      pt: 'Abaixo da caixa de notas no perfil de um candidato há agora uma linha com as pessoas que veem aquela candidatura (recrutadores, gestores e entrevistadores designados). Clique em um nome ou escreva @Nome e a pessoa recebe um aviso que abre o candidato. Só dá para mencionar quem já vê a candidatura, então nada de um candidato chega a quem não deveria ter.',
    },
  ],
} satisfies ChangelogEntry;
