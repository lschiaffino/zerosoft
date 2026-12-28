import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-inbox-error-centered',
  date: '2026-12-08',
  title: {
    en: 'Inbox: a chat that fails to open shows a centered notice',
    es: 'Inbox: un chat que no se puede abrir muestra un aviso centrado',
    pt: 'Inbox: uma conversa que não abre mostra um aviso centralizado',
  },
  items: [
    {
      product: 'inbox',
      en: 'When a chat or the list cannot be loaded, the notice sits in the middle of the panel with Try again and Back to the list at their own size, like an empty state. Before, Try again took the whole width of the panel, stuck to the top left.',
      es: 'Cuando un chat o la lista no se pueden cargar, el aviso queda en el medio del panel con Reintentar y Volver a la lista de su tamaño, como un estado vacío. Antes, Reintentar ocupaba todo el ancho del panel, pegado arriba a la izquierda.',
      pt: 'Quando uma conversa ou a lista não carrega, o aviso fica no meio do painel com Tentar de novo e Voltar para a lista do seu tamanho, como um estado vazio. Antes, Tentar de novo ocupava toda a largura do painel, colado no canto de cima à esquerda.',
    },
  ],
} satisfies ChangelogEntry;
