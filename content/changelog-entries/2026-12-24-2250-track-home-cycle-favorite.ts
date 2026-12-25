import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-2250-track-home-cycle-favorite',
  date: '2026-12-24',
  title: {
    en: 'Track: open on the current cycle or a favorite view',
    es: 'Track: abrí en el cycle en curso o en una vista favorita',
    pt: 'Track: abra no cycle em andamento ou em uma visualização favorita',
  },
  items: [
    {
      product: 'track',
      en: 'The Home view in Track settings › Preferences now also offers the current cycle of any of your teams and your favorite views (team views you starred and your personal views), as in Linear. Track opens there every time you enter it. If the team or the view is no longer available to you, Track opens on the overview and the setting tells you.',
      es: 'La Vista de inicio de Ajustes de Track › Preferencias ahora también ofrece el cycle en curso de cualquiera de tus teams y tus vistas favoritas (las vistas de team que marcaste con estrella y tus vistas personales), como en Linear. Track abre ahí cada vez que entrás. Si el team o la vista ya no están a tu alcance, Track abre en el resumen y el ajuste te lo dice.',
      pt: 'A Visualização inicial em Ajustes do Track › Preferências agora também oferece o cycle em andamento de qualquer um dos seus teams e as suas visualizações favoritas (as de team que você marcou com estrela e as suas pessoais), como no Linear. O Track abre ali toda vez que você entra. Se o team ou a visualização não estiver mais disponível para você, o Track abre na visão geral e o ajuste avisa.',
    },
  ],
} satisfies ChangelogEntry;
