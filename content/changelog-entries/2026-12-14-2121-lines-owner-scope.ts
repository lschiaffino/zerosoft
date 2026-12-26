import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-2121-lines-owner-scope',
  date: '2026-12-14',
  title: {
    en: 'Lines: assign an owner to every line without one, and see which lines you are looking at',
    es: 'Lines: asigná dueño a todas las líneas sin dueño y mirá qué líneas estás viendo',
    pt: 'Lines: atribua dono a todas as linhas sem dono e veja quais linhas você está vendo',
  },
  items: [
    {
      product: 'groups',
      en: 'In Settings › Numbers, the owner of each line is a bordered picker, so it reads as something you can change. Admins see how many lines have no owner and can pick one person to own all of them in one go; nothing is saved until you press Assign. Above the table, one line says which lines you see: in your personal space, the ones added there; as a workspace admin, all of them; as a member, the lines open to everyone, the ones you own and the ones shared with you.',
      es: 'En Ajustes › Números, el dueño de cada línea es un selector con borde, así se ve que se puede cambiar. Los admins ven cuántas líneas no tienen dueño y pueden elegir a una persona como dueña de todas de una vez; no se guarda nada hasta tocar Asignar. Arriba de la tabla, una línea dice qué líneas ves: en tu espacio personal, las que agregaste ahí; como admin del workspace, todas; como member, las abiertas a todos, las tuyas y las que te compartieron.',
      pt: 'Em Configurações › Números, o dono de cada linha é um seletor com borda, para ficar claro que dá para mudar. Os admins veem quantas linhas não têm dono e podem escolher uma pessoa como dona de todas de uma vez; nada é salvo até tocar em Atribuir. Acima da tabela, uma linha diz quais linhas você vê: no seu espaço pessoal, as adicionadas ali; como admin do workspace, todas; como member, as abertas a todos, as suas e as compartilhadas com você.',
    },
  ],
} satisfies ChangelogEntry;
