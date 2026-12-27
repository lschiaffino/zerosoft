import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-0928-track-initiative-update-comments',
  date: '2026-12-22',
  title: {
    en: 'Track: comments and reactions on initiative updates',
    es: 'Track: comentarios y reacciones en los updates de iniciativas',
    pt: 'Track: comentários e reações nos updates de iniciativas',
  },
  items: [
    {
      product: 'track',
      en: 'Initiative updates can be discussed right where they are posted, as in Linear and as project updates already allowed. Open the replies under an update to comment, and react with an emoji to the update or to any comment. The author of the update and everyone who already commented get a notice in the Inbox. You can delete your own comments.',
      es: 'Los updates de las iniciativas se pueden conversar ahí mismo, como en Linear y como ya pasaba con los updates de proyectos. Abrí las respuestas debajo de un update para comentar, y reaccioná con un emoji al update o a cualquier comentario. El autor del update y quienes ya comentaron reciben un aviso en el Inbox. Podés borrar tus propios comentarios.',
      pt: 'Os updates das iniciativas podem ser conversados ali mesmo, como no Linear e como já acontecia com os updates de projetos. Abra as respostas embaixo de um update para comentar, e reaja com um emoji ao update ou a qualquer comentário. O autor do update e quem já comentou recebem um aviso no Inbox. Você pode excluir os seus próprios comentários.',
    },
  ],
} satisfies ChangelogEntry;
