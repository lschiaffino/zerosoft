import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-1437-crm-record-custom-tabs',
  date: '2026-12-12',
  title: {
    en: 'CRM: tabs of your own on the record page',
    es: 'CRM: pestañas propias en la ficha',
    pt: 'CRM: abas próprias na página do registro',
  },
  items: [
    {
      product: 'crm',
      en: 'In Settings › Data › Record page, admins can add up to five tabs of their own to the middle column, next to Overview and Activities. Give each one a name, pick its cards (Overview cards and right column cards) in order, and place it anywhere in the tab row: if it goes first, the record opens on it. Each team view has its own tabs.',
      es: 'En Ajustes › Datos › Ficha de registro, los admins pueden sumar hasta cinco pestañas propias a la columna del medio, al lado de Resumen y Actividades. Cada una lleva un nombre y las tarjetas que elijas (del Resumen y de la columna derecha), en orden, y va en cualquier lugar de la fila: si queda primera, la ficha abre en ella. Cada vista de equipo tiene sus pestañas.',
      pt: 'Em Configurações › Dados › Página do registro, os admins podem adicionar até cinco abas próprias à coluna do meio, ao lado de Visão geral e Atividades. Cada uma tem um nome e os cartões que você escolher (da Visão geral e da coluna direita), em ordem, e fica em qualquer lugar da fileira: se ficar primeiro, o registro abre nela. Cada visão de equipe tem suas abas.',
    },
  ],
} satisfies ChangelogEntry;
