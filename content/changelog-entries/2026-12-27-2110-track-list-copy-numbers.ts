import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-2110-track-list-copy-numbers',
  date: '2026-12-27',
  title: {
    en: 'Track: copying a list from a description keeps its numbers',
    es: 'Track: copiar una lista de una descripción mantiene sus números',
    pt: 'Track: copiar uma lista de uma descrição mantém os números',
  },
  items: [
    {
      product: 'track',
      en: 'Copying a numbered list, a bulleted list or a checklist from an issue description or a comment and pasting it as plain text (a terminal, a chat, an email) lost the "1.", "-" and checkboxes. Now they come along, and copying from the middle of a list keeps the right numbers (2., 3.…). Cutting works the same.',
      es: 'Copiar una lista numerada, con viñetas o de tareas de la descripción de un issue o de un comentario y pegarla como texto plano (una terminal, un chat, un mail) perdía los "1.", los "-" y las casillas. Ahora vienen con la lista, y si copiás desde la mitad de una lista los números siguen bien (2., 3.…). Cortar funciona igual.',
      pt: 'Copiar uma lista numerada, com marcadores ou de tarefas da descrição de um issue ou de um comentário e colar como texto simples (um terminal, um chat, um e-mail) perdia os "1.", os "-" e as caixas de seleção. Agora eles vêm junto, e copiar do meio de uma lista mantém os números certos (2., 3.…). Recortar funciona igual.',
    },
  ],
} satisfies ChangelogEntry;
