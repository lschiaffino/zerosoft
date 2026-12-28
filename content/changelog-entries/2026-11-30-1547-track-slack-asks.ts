import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-1547-track-slack-asks',
  date: '2026-11-30',
  title: {
    en: 'Track: requests from Slack channels (Asks)',
    es: 'Track: pedidos desde canales de Slack (Asks)',
    pt: 'Track: pedidos a partir de canais do Slack (Asks)',
  },
  items: [
    {
      product: 'track',
      en: 'A team owner can pick Slack channels that send requests to the team, in the team settings, Integrations, Requests from Slack. In those channels, anyone can turn a message into a request with More actions, Send a request, or by reacting with the emoji you chose. If you pick a template, Slack asks its fields. The request lands in the team\'s triage, comments sync both ways with the message thread, and the thread gets a note on each status change and when the request is accepted. People without a zerosoft account can send requests too: the issue shows who asked. Only the channels you pick take requests, and private channels only if the Track app is in them.',
      es: 'Quien es dueño de un equipo puede elegir canales de Slack que le mandan pedidos al equipo, en los ajustes del equipo, Integraciones, Pedidos desde Slack. En esos canales, cualquiera convierte un mensaje en un pedido con Más acciones, Send a request, o reaccionando con el emoji que elegiste. Si elegís una plantilla, Slack pide sus campos. El pedido entra al triage del equipo, los comentarios se sincronizan en las dos direcciones con el hilo del mensaje, y el hilo recibe una nota en cada cambio de estado y cuando se acepta el pedido. También pueden pedir personas sin cuenta en zerosoft: el issue muestra quién lo pidió. Solo reciben pedidos los canales que elegís, y los privados solo si la app de Track está adentro.',
      pt: 'Quem é dono de uma equipe pode escolher canais do Slack que enviam pedidos para a equipe, nos ajustes da equipe, Integrações, Pedidos do Slack. Nesses canais, qualquer pessoa transforma uma mensagem em um pedido com Mais ações, Send a request, ou reagindo com o emoji que você escolheu. Se você escolher um modelo, o Slack pede os campos dele. O pedido entra na triagem da equipe, os comentários se sincronizam nas duas direções com a thread da mensagem, e a thread recebe uma nota a cada mudança de status e quando o pedido é aceito. Pessoas sem conta no zerosoft também podem pedir: o issue mostra quem pediu. Só recebem pedidos os canais que você escolhe, e os privados só se o app do Track estiver neles.',
    },
  ],
} satisfies ChangelogEntry;
