import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-track-new-issue-position',
  date: '2026-11-29',
  title: {
    en: 'Track: new issues land at the bottom in Manual order',
    es: 'Track: los issues nuevos quedan abajo en el orden Manual',
    pt: 'Track: issues novos ficam no fim na ordem Manual',
  },
  items: [
    {
      product: 'track',
      en: 'Team lists now open in Manual order, like the rest of Track. In Manual order, issues you have not dragged are listed by when they were created, so a new issue lands at the bottom of its group, right where you typed it in the + New issue row, and stays there after a reload. With another order (Newest, Priority, Due date…) it goes where that order puts it. Either way the list brings it into view and highlights it for a moment; if you are typing in the + New issue row and the order put it off screen, a message tells you instead of moving the list.',
      es: 'Las listas de un team ahora abren en orden Manual, como el resto de Track. En orden Manual, los issues que no arrastraste se listan por fecha de alta, así que un issue nuevo queda abajo de su grupo, justo donde lo escribiste en la fila + Nuevo issue, y sigue ahí al recargar. Con otro orden (Más nuevos, Prioridad, Vencimiento…) va donde ese orden lo pone. En los dos casos la lista lo trae a la vista y lo marca un momento; si estás escribiendo en la fila + Nuevo issue y el orden lo dejó fuera de la pantalla, un aviso te lo dice en vez de mover la lista.',
      pt: 'As listas de um team agora abrem na ordem Manual, como o resto do Track. Na ordem Manual, os issues que você não arrastou aparecem pela data de criação, então um issue novo fica no fim do seu grupo, bem onde você o digitou na linha + Novo issue, e continua lá ao recarregar. Com outra ordem (Mais novos, Prioridade, Prazo…) ele vai para onde essa ordem o coloca. Nos dois casos a lista o traz à vista e o destaca por um momento; se você está digitando na linha + Novo issue e a ordem o deixou fora da tela, um aviso diz isso em vez de mover a lista.',
    },
  ],
} satisfies ChangelogEntry;
