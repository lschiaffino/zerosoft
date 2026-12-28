import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-1749-inbox-team-snippets',
  date: '2026-12-13',
  title: {
    en: 'Inbox: share snippets with your team',
    es: 'Inbox: compartir snippets con el equipo',
    pt: 'Inbox: compartilhar snippets com a equipe',
  },
  items: [
    {
      product: 'inbox',
      en: 'A snippet now has Share with the team (Inbox Settings › Snippets). Everyone in the workspace finds it with ; or / next to their own, and Settings lists it under From your team with who made it. Only that person edits or deletes it, and turning sharing off takes it away from the rest.',
      es: 'Un snippet ahora tiene Compartir con el equipo (Ajustes de Inbox › Snippets). Todas las personas del workspace lo encuentran con ; o / junto a los suyos, y Ajustes lo lista en De tu equipo con quién lo creó. Solo esa persona lo edita o lo borra, y dejar de compartirlo se lo saca al resto.',
      pt: 'Um snippet agora tem Compartilhar com a equipe (Ajustes do Inbox › Snippets). Todas as pessoas do workspace encontram com ; ou / junto com os seus, e Ajustes lista em Da sua equipe com quem criou. Só essa pessoa edita ou apaga, e parar de compartilhar tira dos demais.',
    },
  ],
} satisfies ChangelogEntry;
