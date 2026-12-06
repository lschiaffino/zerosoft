import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-1742-track-linear-sync-cycles-comment-edits',
  date: '2026-12-06',
  title: {
    en: 'Track: cycles and comment edits go out to Linear',
    es: 'Track: los cycles y las ediciones de comentarios salen a Linear',
    pt: 'Track: os cycles e as edições de comentários vão para o Linear',
  },
  items: [
    {
      product: 'track',
      en: 'With the Linear sync on, moving an issue to another cycle in Track, or out of one, moves it in Linear too. A cycle created in Track goes out when the Linear team has a cycle with the same dates; Linear does not let apps create cycles, so one that only exists in Track stays in Track.',
      es: 'Con la sincronización con Linear prendida, mover un issue a otro cycle en Track, o sacarlo, lo mueve también en Linear. Un cycle creado en Track sale cuando el team de Linear tiene uno con las mismas fechas; Linear no deja que las apps creen cycles, así que uno que existe solo en Track queda en Track.',
      pt: 'Com a sincronização com o Linear ligada, mover um issue para outro cycle no Track, ou tirá-lo, também o move no Linear. Um cycle criado no Track vai quando o time do Linear tem um com as mesmas datas; o Linear não deixa apps criarem cycles, então um que existe só no Track fica no Track.',
    },
    {
      product: 'track',
      en: 'Editing a comment in Track edits it in Linear, and edits made in Linear already came in. The sync log shows each edit.',
      es: 'Editar un comentario en Track lo edita en Linear, y las ediciones hechas en Linear ya entraban. El registro de la sincronización muestra cada edición.',
      pt: 'Editar um comentário no Track o edita no Linear, e as edições feitas no Linear já entravam. O registro da sincronização mostra cada edição.',
    },
  ],
} satisfies ChangelogEntry;
