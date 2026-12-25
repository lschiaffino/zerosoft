import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-0444-hydration-replay',
  date: '2026-12-25',
  title: {
    en: 'Pages no longer redraw from scratch right after loading',
    es: 'Las páginas ya no se vuelven a dibujar enteras apenas cargan',
    pt: 'As páginas não são mais redesenhadas do zero logo depois de carregar',
  },
  items: [
    {
      product: 'platform',
      en: 'Now and then, when a page of the app loaded on a slow connection, the browser threw away what it had already shown and drew the whole page again, which looked like a flash and lost the scroll position or a click made during the load. It came from a bug in the version of React that our framework ships, fixed in React 19.3; zerosoft now applies that fix.',
      es: 'De vez en cuando, cuando una página de la app cargaba con una conexión lenta, el navegador tiraba lo que ya había mostrado y dibujaba la página entera de nuevo, y se veía como un parpadeo y se perdía el scroll o un clic hecho mientras cargaba. Venía de un bug de la versión de React que trae nuestro framework, arreglado en React 19.3; zerosoft ahora aplica ese arreglo.',
      pt: 'De vez em quando, quando uma página do app carregava com uma conexão lenta, o navegador descartava o que já tinha mostrado e desenhava a página inteira de novo, o que parecia uma piscada e perdia a rolagem ou um clique feito durante o carregamento. Vinha de um bug da versão do React que nosso framework traz, corrigido no React 19.3; o zerosoft agora aplica essa correção.',
    },
  ],
} satisfies ChangelogEntry;
