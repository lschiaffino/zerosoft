import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-1345-pulse-rage-clicks',
  date: '2026-12-17',
  title: {
    en: 'Pulse: rage clicks',
    es: 'Pulse: rage clicks',
    pt: 'Pulse: rage clicks',
  },
  items: [
    {
      product: 'pulse',
      en: 'With autocapture on, the snippet now sends a $rageclick event when someone clicks 3 times within a second on the same spot (each click under 30 px from the one before), once per burst. Add the zs-no-rageclick class to skip an element, like a counter button, or pass rageclick to init to change the thresholds, the selectors to skip, or turn it off. On the heatmaps page, the new Clicks selector draws only rage clicks over the page and lists the elements that got the most.',
      es: 'Con autocapture prendido, el snippet ahora manda un evento $rageclick cuando alguien hace 3 clics en menos de un segundo sobre el mismo lugar (cada clic a menos de 30 px del anterior), uno por ráfaga. Con la clase zs-no-rageclick se saltea un elemento, como un botón de sumar, y con rageclick en init se cambian los umbrales y los selectores que se saltean, o se apaga. En la página de heatmaps, el nuevo selector Clics dibuja solo los rage clicks sobre la página y lista los elementos que más tuvieron.',
      pt: 'Com o autocapture ligado, o snippet agora envia um evento $rageclick quando alguém clica 3 vezes em menos de um segundo no mesmo lugar (cada clique a menos de 30 px do anterior), um por sequência. Com a classe zs-no-rageclick, um elemento fica de fora, como um botão de somar, e com rageclick no init dá para mudar os limites e os seletores ignorados, ou desligar. Na página de heatmaps, o novo seletor Cliques desenha só os rage clicks sobre a página e lista os elementos que mais tiveram.',
    },
  ],
} satisfies ChangelogEntry;
