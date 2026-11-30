import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-rec-player-loom',
  date: '2026-11-30',
  title: {
    en: 'Rec: a player that preloads and shows what has loaded',
    es: 'Rec: un reproductor que precarga y muestra lo que ya cargó',
    pt: 'Rec: um player que pré-carrega e mostra o que já carregou',
  },
  items: [
    {
      product: 'rec',
      en: 'The player starts loading the video when the page opens, and the timeline shows what has loaded next to what you watched. While it waits for data, a ring shows in the middle without moving anything.',
      es: 'El reproductor empieza a cargar el video apenas abrís la página, y la línea de tiempo muestra lo que ya cargó al lado de lo que viste. Mientras espera datos, un aro aparece en el medio sin mover nada.',
      pt: 'O player começa a carregar o vídeo assim que a página abre, e a linha do tempo mostra o que já carregou ao lado do que você assistiu. Enquanto espera dados, um anel aparece no meio sem mover nada.',
    },
    {
      product: 'rec',
      en: 'The speeds are now the ones Loom offers (0.5x, 0.8x, 1x, 1.2x, 1.5x, 1.7x, 2x and 2.5x), and the one you pick is remembered. The speed menu closes with Esc or a click outside.',
      es: 'Las velocidades ahora son las de Loom (0.5x, 0.8x, 1x, 1.2x, 1.5x, 1.7x, 2x y 2.5x), y la que elegís queda guardada. El menú de velocidad se cierra con Esc o con un clic afuera.',
      pt: 'As velocidades agora são as do Loom (0.5x, 0.8x, 1x, 1.2x, 1.5x, 1.7x, 2x e 2.5x), e a que você escolhe fica salva. O menu de velocidade fecha com Esc ou com um clique fora.',
    },
    {
      product: 'rec',
      en: 'Keyboard shortcuts work as soon as the page opens: space or K, arrows for 5 seconds, J and L for 10, 0 to 9 to jump, and < and > for speed (Home and End with the player focused). A video picks up where you left it in that browser, with a button to start over.',
      es: 'Los atajos de teclado andan apenas abrís la página: espacio o K, flechas para 5 segundos, J y L para 10, 0 a 9 para saltar, y < y > para la velocidad (Inicio y Fin con el foco en el reproductor). Un video sigue donde lo dejaste en ese navegador, con un botón para empezar desde el principio.',
      pt: 'Os atalhos de teclado funcionam assim que a página abre: espaço ou K, setas para 5 segundos, J e L para 10, 0 a 9 para pular, e < e > para a velocidade (Home e End com o foco no player). Um vídeo continua de onde você parou nesse navegador, com um botão para começar do início.',
    },
  ],
} satisfies ChangelogEntry;
