import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-1850-status-speed',
  date: '2026-12-15',
  title: {
    en: 'Status page: how fast Lines, Inbox and the app are, in public',
    es: 'Página de estado: qué tan rápidos son Lines, Inbox y la app, a la vista',
    pt: 'Página de status: a velocidade do Lines, do Inbox e do app, em público',
  },
  items: [
    {
      product: 'platform',
      en: 'status.zerosoft.ai has a new Speed section. For each interaction in Lines, Inbox and the app (opening a chat, sending a message, loading the list, the first paint of a page) it shows p50, p75 and p95 for the last 7 days against its budget, a 30-day trend, and phones apart from computers. Below it, each speed improvement with its before and after. The browser numbers come from one in ten sessions and carry no page address, ids or text; with Do Not Track or Global Privacy Control on, nothing is measured.',
      es: 'status.zerosoft.ai tiene una sección nueva, Velocidad. Para cada interacción de Lines, Inbox y la app (abrir un chat, mandar un mensaje, cargar la lista, el primer pintado de una página) muestra el p50, el p75 y el p95 de los últimos 7 días contra su presupuesto, la tendencia de 30 días, y el celular aparte de la computadora. Abajo, cada mejora de velocidad con su antes y su después. Los números del navegador salen de una de cada diez sesiones y no llevan la dirección de la página, ids ni textos; con "Do Not Track" o Global Privacy Control prendidos no se mide nada.',
      pt: 'status.zerosoft.ai tem uma seção nova, Velocidade. Para cada interação do Lines, do Inbox e do app (abrir uma conversa, enviar uma mensagem, carregar a lista, a primeira pintura de uma página) mostra o p50, o p75 e o p95 dos últimos 7 dias contra o orçamento, a tendência de 30 dias, e o celular separado do computador. Abaixo, cada melhoria de velocidade com o antes e o depois. Os números do navegador vêm de uma de cada dez sessões e não levam o endereço da página, ids nem textos; com Do Not Track ou Global Privacy Control ligados, nada é medido.',
    },
  ],
} satisfies ChangelogEntry;
