import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-1100-track-pr-review-threads',
  date: '2026-12-16',
  title: {
    en: 'Track: reply to and resolve review threads, and suggest changes',
    es: 'Track: respondé y resolvé hilos de review, y sugerí cambios',
    pt: 'Track: responda e resolva threads de review, e sugira mudanças',
  },
  items: [
    {
      product: 'track',
      en: 'In the pull request review inside an issue, each line comment thread now has Reply and Resolve conversation. Replies go to GitHub right away under your name; resolved threads fold away like on GitHub and can be reopened. When you comment on a line, Suggest change adds a suggestion block with the line, so the author can apply it on GitHub in one click; suggestions show as their own block in the thread.',
      es: 'En la revisión de un pull request dentro del issue, cada hilo de comentarios en una línea ahora tiene Responder y Resolver conversación. Las respuestas llegan a GitHub enseguida a tu nombre; los hilos resueltos se pliegan como en GitHub y se pueden reabrir. Al comentar una línea, Sugerir cambio agrega un bloque de sugerencia con la línea, así quien abrió el pull request la aplica en GitHub con un clic; las sugerencias se ven como un bloque aparte en el hilo.',
      pt: 'Na revisão de um pull request dentro do issue, cada thread de comentários em uma linha agora tem Responder e Resolver conversa. As respostas vão ao GitHub na hora no seu nome; as threads resolvidas se recolhem como no GitHub e podem ser reabertas. Ao comentar uma linha, Sugerir mudança adiciona um bloco de sugestão com a linha, para que quem abriu o pull request a aplique no GitHub com um clique; as sugestões aparecem como um bloco próprio na thread.',
    },
  ],
} satisfies ChangelogEntry;
