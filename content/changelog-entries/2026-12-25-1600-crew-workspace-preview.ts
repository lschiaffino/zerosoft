import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1600-crew-workspace-preview',
  date: '2026-12-25',
  title: {
    en: 'Crew: preview your dev server inside the workspace',
    es: 'Crew: mirá tu dev server adentro del workspace',
    pt: 'Crew: veja seu dev server dentro do workspace',
  },
  items: [
    {
      product: 'crew',
      en: 'Workspaces have a Preview tab. Start the dev server in a terminal tab, choose its port and press Show preview: the app opens in a pane next to the agent, with Reload and Open in a new tab. The preview link is public while it is on, and Stop sharing turns it off.',
      es: 'Los workspaces tienen una pestaña Vista previa. Levantá el dev server en una pestaña de terminal, elegí su puerto y tocá Mostrar vista previa: la app se abre en un panel al lado del agente, con Recargar y Abrir en otra pestaña. El link de la vista previa es público mientras está prendida, y Dejar de compartir la apaga.',
      pt: 'Os workspaces têm uma aba Pré-visualização. Suba o dev server numa aba de terminal, escolha a porta e toque em Mostrar pré-visualização: o app abre num painel ao lado do agente, com Recarregar e Abrir em outra aba. O link da pré-visualização é público enquanto está ligada, e Parar de compartilhar desliga.',
    },
  ],
} satisfies ChangelogEntry;
