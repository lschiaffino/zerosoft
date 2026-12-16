import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-1828-personal-space-hidden',
  date: '2026-12-15',
  title: {
    en: 'If you belong to a workspace, you always land in it',
    es: 'Si sos parte de un workspace, siempre entrás en él',
    pt: 'Se você faz parte de um workspace, sempre entra nele',
  },
  items: [
    {
      product: 'platform',
      en: 'The workspace menu no longer lists a personal space next to your team workspace, and opening the app always takes you to the workspace you used last. Lines, chats and records no longer seem to go missing because they were in the other space. Nothing was deleted: what you had in your personal space is still there. If you are not part of any workspace, everything stays as before.',
      es: 'El menú de workspaces ya no muestra un espacio personal al lado del workspace de tu equipo, y al abrir la app entrás siempre al último workspace que usaste. Ya no parece que faltan líneas, chats o registros porque estaban en el otro espacio. No se borró nada: lo que tenías en tu espacio personal sigue ahí. Si no sos parte de ningún workspace, todo sigue como antes.',
      pt: 'O menu de workspaces não mostra mais um espaço pessoal ao lado do workspace da sua equipe, e ao abrir o app você entra sempre no último workspace que usou. Linhas, chats e registros não parecem mais sumir por estarem no outro espaço. Nada foi apagado: o que você tinha no espaço pessoal continua lá. Se você não faz parte de nenhum workspace, tudo continua como antes.',
    },
  ],
} satisfies ChangelogEntry;
