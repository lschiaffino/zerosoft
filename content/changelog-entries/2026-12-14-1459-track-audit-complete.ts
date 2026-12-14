import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-1459-track-audit-complete',
  date: '2026-12-14',
  title: {
    en: 'Track: a fuller audit log',
    es: 'Track: un audit log más completo',
    pt: 'Track: um audit log mais completo',
  },
  items: [
    {
      product: 'track',
      en: 'The audit log in Track settings now records comment edits and deletions, issue relations added and removed, and imports started, with their source. Access changes name the member they affect, the new role and the team permissions in words, and the CSV export has a member column. You can filter by person and by a range of days, and the CSV keeps the same filters.',
      es: 'El audit log de los ajustes de Track ahora registra las ediciones y los borrados de comentarios, las relaciones entre issues que se agregan y se quitan, y los imports que empiezan, con su origen. Los cambios de acceso dicen a qué miembro afectan, el rol nuevo y los permisos del team en palabras, y el export CSV tiene una columna de miembro. Se puede filtrar por persona y por un rango de días, y el CSV respeta los mismos filtros.',
      pt: 'O audit log dos ajustes do Track agora registra edições e exclusões de comentários, relações entre issues adicionadas e removidas, e importações iniciadas, com a origem. As mudanças de acesso dizem qual membro afetam, o papel novo e as permissões do team em palavras, e o export CSV tem uma coluna de membro. Dá para filtrar por pessoa e por um intervalo de dias, e o CSV mantém os mesmos filtros.',
    },
  ],
} satisfies ChangelogEntry;
