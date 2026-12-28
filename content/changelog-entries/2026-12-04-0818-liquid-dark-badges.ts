import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-0818-liquid-dark-badges',
  date: '2026-12-04',
  title: {
    en: 'Liquid, dark mode: status labels keep their background',
    es: 'Líquido, modo oscuro: las etiquetas de estado vuelven a tener fondo',
    pt: 'Líquido, modo escuro: as etiquetas de status voltam a ter fundo',
  },
  items: [
    {
      product: 'crm',
      en: 'With the Liquid look in dark mode, labels like a lead’s stage in the CRM leads table had the same color as the box behind them and read as loose text. They show as a label again.',
      es: 'Con el aspecto Líquido en modo oscuro, etiquetas como la etapa de un lead en la tabla de leads del CRM tenían el mismo color que la caja de atrás y se leían como texto suelto. Se ven otra vez como etiqueta.',
      pt: 'Com o visual Líquido no modo escuro, etiquetas como a etapa de um lead na tabela de leads do CRM tinham a mesma cor da caixa atrás e pareciam texto solto. Voltam a aparecer como etiqueta.',
    },
  ],
} satisfies ChangelogEntry;
