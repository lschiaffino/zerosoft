import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-track-peek-edit-all',
  date: '2026-11-29',
  title: {
    en: 'Track: edit the whole issue from the peek',
    es: 'Track: editá el issue entero desde la vista rápida',
    pt: 'Track: edite o issue inteiro pela visualização rápida',
  },
  items: [
    {
      product: 'track',
      en: 'The peek (Space on a row) now edits everything without opening the issue. Click the title or press R to rename it (Enter saves, Esc discards, ⌘Z undoes and the row updates right away), write in the description with the same editor as the issue page (it saves on its own), add sub-issues one after another from the "Add sub-issue" row and mark them done from their status, and comment in the same thread. Properties still change with S, P, A and the chips.',
      es: 'La vista rápida (Espacio sobre una fila) ahora edita todo sin abrir el issue. Hacé clic en el título o apretá R para renombrarlo (Enter guarda, Esc descarta, ⌘Z deshace y la fila cambia al instante), escribí en la descripción con el mismo editor de la página del issue (se guarda sola), agregá sub-issues seguidos desde la fila "Agregar sub-issue" y marcalos hechos desde su estado, y comentá en el mismo hilo. Las propiedades se siguen cambiando con S, P, A y los chips.',
      pt: 'A visualização rápida (Espaço sobre uma linha) agora edita tudo sem abrir o issue. Clique no título ou pressione R para renomeá-lo (Enter salva, Esc descarta, ⌘Z desfaz e a linha muda na hora), escreva na descrição com o mesmo editor da página do issue (salva sozinha), adicione sub-issues em sequência pela linha "Adicionar sub-issue" e marque-os como concluídos pelo status, e comente na mesma thread. As propriedades continuam mudando com S, P, A e os chips.',
    },
  ],
} satisfies ChangelogEntry;
