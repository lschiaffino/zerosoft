import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-1810-lines-owner-on-add',
  date: '2026-12-15',
  title: {
    en: 'Lines: a new line belongs to whoever adds it, admins too',
    es: 'Lines: una línea nueva es de quien la agrega, también si es admin',
    pt: 'Lines: uma linha nova é de quem a adiciona, admins também',
  },
  items: [
    {
      product: 'groups',
      en: 'When an admin adds a line, they are now its owner, just like a member who adds one. The line stays open to everyone in the workspace, as before; only a member’s line starts private. Lines added earlier keep their owner, or no owner: in Settings › Numbers an admin can still assign one to all of them at once.',
      es: 'Cuando un admin agrega una línea, ahora queda como su dueño, igual que un member que agrega una. La línea sigue abierta a todo el workspace, como antes; solo la de un member arranca privada. Las líneas que ya estaban mantienen su dueño, o siguen sin dueño: en Ajustes › Números un admin les puede asignar uno a todas de una vez.',
      pt: 'Quando um admin adiciona uma linha, agora ele fica como dono dela, igual a um member que adiciona uma. A linha continua aberta a todo o workspace, como antes; só a de um member começa privada. As linhas que já existiam mantêm o dono, ou continuam sem dono: em Configurações › Números um admin pode atribuir um a todas de uma vez.',
    },
  ],
} satisfies ChangelogEntry;
