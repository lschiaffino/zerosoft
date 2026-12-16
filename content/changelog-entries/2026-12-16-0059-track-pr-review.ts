import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-0059-track-pr-review',
  date: '2026-12-16',
  title: {
    en: 'Track: review a pull request from the issue',
    es: 'Track: revisá un pull request desde el issue',
    pt: 'Track: revise um pull request pelo issue',
  },
  items: [
    {
      product: 'track',
      en: 'Each pull request linked to an issue has a Review changes button. It opens the diff file by file with the reviews and line comments the pull request already has. Comment on any line, then comment, approve or request changes in one review that goes to GitHub under your name, with the GitHub account you connected in Fleet. The review shows on the issue right away.',
      es: 'Cada pull request vinculado a un issue tiene un botón Revisar cambios. Abre el diff archivo por archivo con las reviews y los comentarios en líneas que ya tiene el pull request. Comentás cualquier línea y después comentás, aprobás o pedís cambios en una sola review que llega a GitHub a tu nombre, con la cuenta de GitHub que conectaste en Fleet. La review se ve en el issue al instante.',
      pt: 'Cada pull request vinculado a um issue tem um botão Revisar mudanças. Ele abre o diff arquivo por arquivo com as reviews e os comentários em linhas que o pull request já tem. Você comenta qualquer linha e depois comenta, aprova ou pede mudanças em uma única review que vai ao GitHub no seu nome, com a conta do GitHub que você conectou no Fleet. A review aparece no issue na hora.',
    },
  ],
} satisfies ChangelogEntry;
