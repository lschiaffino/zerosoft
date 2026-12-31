import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-1446-shop-webhooks',
  date: '2026-12-21',
  title: {
    en: 'Shop: orders and low stock in your webhooks',
    es: 'Shop: pedidos y poco stock en tus webhooks',
    pt: 'Shop: pedidos e estoque baixo nos seus webhooks',
  },
  items: [
    {
      product: 'shop',
      en: 'Settings › API and webhooks has a Shop group with four events: order placed, order paid, order fulfilled and stock running low. Each delivery carries the order with its items, totals, customer, shipping address and tracking, signed like every other webhook. Only webhooks created by someone with access to Shop get them, and only that person can read the delivery body in the log.',
      es: 'Ajustes › API y webhooks tiene un grupo Shop con cuatro eventos: pedido hecho, pedido pagado, pedido enviado y poco stock. Cada entrega lleva el pedido con sus productos, totales, cliente, dirección de envío y seguimiento, firmada como el resto de los webhooks. Solo los reciben los webhooks que creó alguien con acceso a Shop, y solo esa persona ve el cuerpo de la entrega en el log.',
      pt: 'Ajustes › API e webhooks tem um grupo Shop com quatro eventos: pedido feito, pedido pago, pedido enviado e estoque baixo. Cada entrega leva o pedido com seus produtos, totais, cliente, endereço de entrega e rastreio, assinada como os demais webhooks. Só os webhooks criados por alguém com acesso ao Shop recebem, e só essa pessoa vê o corpo da entrega no log.',
    },
  ],
} satisfies ChangelogEntry;
