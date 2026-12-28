import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-0918-track-project-slack-channel',
  date: '2026-12-14',
  title: {
    en: 'Track: a Slack channel for each project',
    es: 'Track: un canal de Slack para cada project',
    pt: 'Track: um canal do Slack para cada project',
  },
  items: [
    {
      product: 'track',
      en: 'A project has a Slack section in its right column, like project channels in Linear. Create makes a public channel named after the project through the workspace\'s Slack connection, or you can link a channel that already exists. Every project update is then posted there with its author, health and text, and Unlink stops it. Workspaces that connected Slack before this need to reconnect it once to create channels; linking an existing one works right away.',
      es: 'Un project tiene una sección Slack en su columna derecha, como los canales de project de Linear. Crear arma un canal público con el nombre del project a través de la conexión de Slack del workspace, o se puede vincular un canal que ya existe. Desde ahí cada update del project se publica en el canal con su autor, salud y texto, y Desvincular lo corta. Los workspaces que conectaron Slack antes tienen que reconectarlo una vez para crear canales; vincular uno existente anda de entrada.',
      pt: 'Um project tem uma seção Slack na coluna da direita, como os canais de project do Linear. Criar abre um canal público com o nome do project pela conexão do Slack do workspace, ou dá para vincular um canal que já existe. A partir daí cada update do project é publicado no canal com autor, saúde e texto, e Desvincular interrompe. Workspaces que conectaram o Slack antes precisam reconectá-lo uma vez para criar canais; vincular um existente funciona na hora.',
    },
  ],
} satisfies ChangelogEntry;
