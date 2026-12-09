import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-09-0651-track-view-slack-channel',
  date: '2026-12-09',
  title: {
    en: 'Track: a saved view can post new issues to a Slack channel',
    es: 'Track: una vista guardada puede publicar los issues nuevos en un canal de Slack',
    pt: 'Track: uma visualização salva pode publicar os issues novos em um canal do Slack',
  },
  items: [
    {
      product: 'track',
      en: 'In the views menu, each saved view has a channel button. The view owner or a workspace admin picks a channel from the Slack connected to the workspace, and from then on every issue that enters the view, when it is created or changed, is posted to that channel with its identifier, title and a link. Only issues from teams open to the whole workspace are posted: nothing from a private team goes to the channel, not even the title, because people in the channel may not have access to it. Pick "No channel" to stop. Without Slack connected, the option shows as unavailable with a link to connect it.',
      es: 'En el menú de vistas, cada vista guardada tiene un botón de canal. El dueño de la vista o un admin del workspace elige un canal del Slack conectado al workspace, y desde ahí cada issue que entra a la vista, al crearlo o cambiarlo, se publica en ese canal con su identificador, su título y un link. Solo se publican issues de teams abiertos a todo el workspace: de un team privado no sale nada al canal, ni el título, porque la gente del canal puede no tener acceso. Para cortarlo, se elige "Sin canal". Sin Slack conectado, la opción aparece deshabilitada con un link para conectarlo.',
      pt: 'No menu de visualizações, cada visualização salva tem um botão de canal. O dono da visualização ou um admin do workspace escolhe um canal do Slack conectado ao workspace, e a partir daí cada issue que entra na visualização, ao ser criado ou alterado, é publicado nesse canal com seu identificador, título e um link. Só são publicados issues de times abertos a todo o workspace: de um time privado nada vai para o canal, nem o título, porque as pessoas do canal podem não ter acesso. Para parar, escolha "Sem canal". Sem o Slack conectado, a opção aparece desativada com um link para conectá-lo.',
    },
  ],
} satisfies ChangelogEntry;
