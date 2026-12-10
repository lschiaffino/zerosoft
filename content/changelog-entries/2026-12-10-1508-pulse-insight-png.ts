import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-1508-pulse-insight-png',
  date: '2026-12-10',
  title: {
    en: 'Pulse: export an insight as PNG',
    es: 'Pulse: exportá un insight como PNG',
    pt: 'Pulse: exporte um insight como PNG',
  },
  items: [
    {
      product: 'pulse',
      en: 'The insight editor has an Export PNG button next to Export CSV. It downloads the result as an image, with the insight name on top, at twice the screen resolution and in the mode you are using (light or dark). Tables that scroll on screen, like a retention table on a phone, come out in full. It works for every kind of insight, saved or not.',
      es: 'El editor de insights tiene un botón Exportar PNG al lado de Exportar CSV. Baja el resultado como imagen, con el nombre del insight arriba, al doble de la resolución de pantalla y en el modo que estés usando (claro u oscuro). Las tablas que en pantalla tienen scroll, como una de retención en el celular, salen enteras. Funciona con todas las clases de insight, guardados o no.',
      pt: 'O editor de insights tem um botão Exportar PNG ao lado de Exportar CSV. Ele baixa o resultado como imagem, com o nome do insight em cima, no dobro da resolução da tela e no modo que você estiver usando (claro ou escuro). Tabelas que têm rolagem na tela, como uma de retenção no celular, saem inteiras. Funciona com todos os tipos de insight, salvos ou não.',
    },
  ],
} satisfies ChangelogEntry;
