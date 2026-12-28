import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-1358-pulse-conversion-goal',
  date: '2026-12-11',
  title: {
    en: 'Pulse: conversion goals on the web analytics page',
    es: 'Pulse: objetivos de conversión en la analítica web',
    pt: 'Pulse: metas de conversão no analytics web',
  },
  items: [
    {
      product: 'pulse',
      en: 'The web analytics page has a conversion goal selector next to the date range, like PostHog. Pick a custom event, such as signup, or a saved action, and the page shows conversions, unique conversions and the conversion rate (the share of visitors who completed the goal), each with the change against the previous period. The page filters apply too: click a channel or a page to see how that traffic converts. The goal stays in the URL, so you can share the view.',
      es: 'La analítica web tiene un selector de objetivo de conversión al lado del rango de fechas, como PostHog. Elegí un evento propio, por ejemplo signup, o una acción guardada, y la página muestra las conversiones, las conversiones únicas y la tasa de conversión (la parte de los visitantes que cumplió el objetivo), cada una con el cambio contra el período anterior. Los filtros de la página también valen: tocá un canal o una página para ver cómo convierte ese tráfico. El objetivo queda en la URL, así que podés compartir la vista.',
      pt: 'O analytics web tem um seletor de meta de conversão ao lado do período, como o PostHog. Escolha um evento próprio, por exemplo signup, ou uma ação salva, e a página mostra as conversões, as conversões únicas e a taxa de conversão (a parte dos visitantes que cumpriu a meta), cada uma com a variação contra o período anterior. Os filtros da página também valem: clique em um canal ou em uma página para ver como esse tráfego converte. A meta fica na URL, então dá para compartilhar a visualização.',
    },
  ],
} satisfies ChangelogEntry;
