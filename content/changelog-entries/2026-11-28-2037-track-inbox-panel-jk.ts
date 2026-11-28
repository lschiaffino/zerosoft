import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-28-track-inbox-panel-jk',
  date: '2026-11-28',
  title: {
    en: 'Track: J and K no longer reload the project in the inbox panel',
    es: 'Track: J y K ya no vuelven a cargar el project en el panel de la bandeja',
    pt: 'Track: J e K não recarregam mais o project no painel da caixa de entrada',
  },
  items: [
    {
      product: 'track',
      en: 'Moving with J and K between two notifications of the same project no longer reloads the project in the inbox panel: it switches to the tab the notification points to (Overview or Updates) and scrolls to the comments when the notification is about a comment. A notification without a place to scroll to opens the panel at the top.',
      es: 'Moverte con J y K entre dos avisos del mismo project ya no vuelve a cargar el project en el panel de la bandeja: cambia a la pestaña que pide el aviso (Resumen o Updates) y baja hasta los comentarios cuando el aviso es de un comentario. Un aviso sin lugar al que bajar abre el panel arriba.',
      pt: 'Navegar com J e K entre dois avisos do mesmo project não recarrega mais o project no painel da caixa de entrada: ele muda para a aba que o aviso indica (Visão geral ou Updates) e desce até os comentários quando o aviso é de um comentário. Um aviso sem lugar para descer abre o painel no topo.',
    },
  ],
} satisfies ChangelogEntry;
