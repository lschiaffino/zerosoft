import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-0230-crew-diff-dash-lines',
  date: '2026-12-28',
  title: {
    en: 'Crew: the diff shows every line, SQL comments included',
    es: 'Crew: el diff muestra todas las líneas, también los comentarios de SQL',
    pt: 'Crew: o diff mostra todas as linhas, inclusive os comentários de SQL',
  },
  items: [
    {
      product: 'crew',
      en: 'A removed line that started with "-- " (a comment in SQL or Lua) or an added line that started with "++ " was missing from the diff of a task, the counts came out one short, and the line numbers after it were off by one, so a note on those lines pointed the agent at the wrong line. Now every line shows up with its right number. The pull request review in Track uses the same diff and gets the fix too.',
      es: 'Una línea borrada que empezaba con "-- " (un comentario en SQL o Lua) o una agregada que empezaba con "++ " no aparecía en el diff de una tarea, los totales daban uno menos y los números de línea siguientes quedaban corridos, así que una nota en esas líneas le marcaba al agente la línea equivocada. Ahora se ve cada línea con su número correcto. La revisión de pull requests en Track usa el mismo diff y también queda arreglada.',
      pt: 'Uma linha removida que começava com "-- " (um comentário em SQL ou Lua) ou uma adicionada que começava com "++ " não aparecia no diff de uma tarefa, os totais saíam com uma a menos e os números de linha seguintes ficavam deslocados, então uma nota nessas linhas apontava ao agente a linha errada. Agora cada linha aparece com o número certo. A revisão de pull requests no Track usa o mesmo diff e também fica corrigida.',
    },
  ],
} satisfies ChangelogEntry;
