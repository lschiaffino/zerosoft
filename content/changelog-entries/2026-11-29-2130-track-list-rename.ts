import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-track-list-rename',
  date: '2026-11-29',
  title: {
    en: 'Track: rename an issue from the list with R',
    es: 'Track: renombrá un issue desde la lista con R',
    pt: 'Track: renomeie um issue pela lista com R',
  },
  items: [
    {
      product: 'track',
      en: 'Hover a row or board card (or move to it with J/K) and press R, or pick Rename in ⌘K: the title turns into a field right there, with the text selected. Enter saves and ⌘Z undoes it; Esc leaves it as it was. No need to open the issue.',
      es: 'Pasá el mouse por una fila o tarjeta (o llegá con J/K) y apretá R, o elegí Renombrar en ⌘K: el título se vuelve un campo ahí mismo, con el texto elegido. Enter guarda y ⌘Z lo deshace; Esc lo deja como estaba. No hace falta abrir el issue.',
      pt: 'Passe o mouse sobre uma linha ou cartão (ou chegue com J/K) e pressione R, ou escolha Renomear no ⌘K: o título vira um campo ali mesmo, com o texto selecionado. Enter salva e ⌘Z desfaz; Esc deixa como estava. Não precisa abrir o issue.',
    },
  ],
} satisfies ChangelogEntry;
