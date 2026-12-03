import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-0310-public-pages-framing',
  date: '2026-11-30',
  title: {
    en: 'Public pages open on their own, not inside other sites',
    es: 'Las páginas públicas se abren solas, no dentro de otros sitios',
    pt: 'As páginas públicas abrem sozinhas, não dentro de outros sites',
  },
  items: [
    {
      product: 'docs',
      en: 'Help centers, shared documents and boards, signing, invoice and quote pages and the rest of the public pages can only be shown inside zerosoft pages, not inside another website. What is meant to be embedded keeps working anywhere: forms, booking pages, shared Analytics and BI dashboards, and Rec video embeds.',
      es: 'Los centros de ayuda, los documentos y pizarras compartidos, las páginas de firma, facturas y presupuestos y el resto de las páginas públicas solo se pueden mostrar dentro de páginas de zerosoft, no dentro de otro sitio. Lo que está hecho para embeberse sigue andando en cualquier lado: formularios, páginas de reserva, tableros compartidos de Analytics y BI, y los embeds de videos de Rec.',
      pt: 'Centros de ajuda, documentos e quadros compartilhados, páginas de assinatura, faturas e orçamentos e o resto das páginas públicas só podem aparecer dentro de páginas do zerosoft, não dentro de outro site. O que é feito para ser incorporado continua funcionando em qualquer lugar: formulários, páginas de agendamento, painéis compartilhados do Analytics e do BI, e os embeds de vídeos do Rec.',
    },
  ],
} satisfies ChangelogEntry;
