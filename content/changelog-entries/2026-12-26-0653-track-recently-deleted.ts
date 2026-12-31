import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-0653-track-recently-deleted',
  date: '2026-12-26',
  title: {
    en: 'Track: deleted issues can be restored for 30 days',
    es: 'Track: los issues borrados se pueden restaurar durante 30 días',
    pt: 'Track: issues excluídos podem ser restaurados por 30 dias',
  },
  items: [
    {
      product: 'track',
      en: 'A deleted issue no longer disappears on the spot. It goes to Recently deleted, a new view of its team (the archive icon in the team header), and stays there for 30 days. Restore brings it back as it was, with its sub-issues, comments and attachments. Workspace owners and admins can also delete it for good. Only people who can see the team see its deleted issues. Issues deleted before today are not recoverable.',
      es: 'Un issue borrado ya no desaparece en el momento. Va a Borrados hace poco, una vista nueva de su team (el ícono de archivo en el encabezado del team), y queda ahí 30 días. Restaurar lo trae de vuelta como estaba, con sus sub-issues, comentarios y adjuntos. Los dueños y admins del workspace también lo pueden borrar del todo. Solo quienes ven el team ven sus issues borrados. Lo que se borró antes de hoy no se puede recuperar.',
      pt: 'Um issue excluído não desaparece mais na hora. Ele vai para Excluídos recentemente, uma nova visão da equipe (o ícone de arquivo no cabeçalho da equipe), e fica lá por 30 dias. Restaurar o traz de volta como estava, com sub-issues, comentários e anexos. Donos e admins do workspace também podem excluí-lo de vez. Só quem vê a equipe vê os issues excluídos dela. O que foi excluído antes de hoje não pode ser recuperado.',
    },
  ],
} satisfies ChangelogEntry;
