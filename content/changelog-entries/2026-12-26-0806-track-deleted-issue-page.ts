import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-0806-track-deleted-issue-page',
  date: '2026-12-26',
  title: {
    en: 'Track: the link to a deleted issue tells you it can be restored',
    es: 'Track: el link a un issue borrado te avisa que se puede restaurar',
    pt: 'Track: o link de um issue excluído avisa que ele pode ser restaurado',
  },
  items: [
    {
      product: 'track',
      en: 'Opening the link to an issue that is in Recently deleted no longer shows a not found page: it says the issue was deleted, how many days are left to restore it, and takes you to the Recently deleted view of its team. Only people who can see the team get this.',
      es: 'Abrir el link de un issue que está en Borrados hace poco ya no muestra una página de no encontrado: dice que el issue se borró, cuántos días quedan para restaurarlo y te lleva a Borrados hace poco de su team. Solo lo ve quien puede ver el team.',
      pt: 'Abrir o link de um issue que está em Excluídos recentemente não mostra mais uma página de não encontrado: diz que o issue foi excluído, quantos dias restam para restaurá-lo e leva você a Excluídos recentemente do team. Só quem pode ver o team vê isso.',
    },
    {
      product: 'track',
      en: 'Deleting an issue for good from Recently deleted is now written to the audit log, with who did it.',
      es: 'Borrar un issue del todo desde Borrados hace poco ahora queda en el audit log, con quién lo hizo.',
      pt: 'Excluir um issue de vez em Excluídos recentemente agora fica no audit log, com quem fez isso.',
    },
  ],
} satisfies ChangelogEntry;
