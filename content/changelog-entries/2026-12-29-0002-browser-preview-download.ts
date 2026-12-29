import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-0002-browser-preview-download',
  date: '2026-12-29',
  title: {
    en: 'Browser: an installable preview for Mac, for the zerosoft team first',
    es: 'Browser: una vista previa instalable para Mac, primero para el equipo de zerosoft',
    pt: 'Browser: uma prévia instalável para Mac, primeiro para a equipe da zerosoft',
  },
  items: [
    {
      product: 'browser',
      en: 'The browser now has preview builds for Macs with Apple silicon, published on GitHub with each new version. The zerosoft team downloads them from Browser in the app; everyone else still sees the waitlist. The preview is not notarized by Apple yet, so the first time you open it you right-click the app and choose Open.',
      es: 'El navegador ya tiene versiones de vista previa para Mac con Apple silicon, publicadas en GitHub con cada versión nueva. El equipo de zerosoft las baja desde Browser en la app; el resto sigue viendo la lista de espera. La vista previa todavía no está notarizada por Apple, así que la primera vez que la abrís hacés clic derecho en la app y elegís Abrir.',
      pt: 'O navegador agora tem versões de prévia para Mac com Apple silicon, publicadas no GitHub a cada nova versão. A equipe da zerosoft baixa pelo Browser no app; os demais continuam vendo a lista de espera. A prévia ainda não é notarizada pela Apple, então na primeira vez que você abrir clique com o botão direito no app e escolha Abrir.',
    },
  ],
} satisfies ChangelogEntry;
