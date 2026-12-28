import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-1721-members-access-checkboxes',
  date: '2026-12-11',
  title: {
    en: 'Members: app checkboxes no longer jump back when you change several in a row',
    es: 'Miembros: las apps de una persona ya no vuelven a marcarse solas al cambiar varias seguidas',
    pt: 'Membros: os apps de uma pessoa não voltam a ser marcados sozinhos ao mudar vários seguidos',
  },
  items: [
    {
      product: 'platform',
      en: 'In Settings › Members, "See what they can see": turning several apps on or off quickly could bring back an app you had just turned off, and the next change saved it on again. Each checkbox now keeps what you chose.',
      es: 'En Ajustes › Miembros, "Qué puede ver": al prender o apagar varias apps rápido, una que acababas de apagar podía volver a marcarse, y el cambio siguiente la guardaba prendida otra vez. Ahora cada checkbox queda como lo dejaste.',
      pt: 'Em Ajustes › Membros, "O que pode ver": ao ligar ou desligar vários apps rápido, um app que você tinha acabado de desligar podia voltar a ser marcado, e a mudança seguinte o salvava ligado de novo. Agora cada checkbox fica como você deixou.',
    },
  ],
} satisfies ChangelogEntry;
