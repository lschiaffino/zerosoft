import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-2014-track-slack-asks-channels',
  date: '2026-12-04',
  title: {
    en: 'Track: Slack request channels can be set up again, one workspace per channel',
    es: 'Track: los canales de pedidos de Slack se pueden configurar de nuevo, un workspace por canal',
    pt: 'Track: os canais de pedidos do Slack podem ser configurados de novo, um workspace por canal',
  },
  items: [
    {
      product: 'track',
      en: 'You can set up channels for requests from Slack again. A channel belongs to one workspace: if several workspaces connect the same Slack, the second one can’t pick a channel the first already uses. A private channel needs a workspace admin who linked their Slack account in Track settings, Notifications, and is a member of the channel, and it stops taking requests if that person leaves the channel or stops being an admin. Only full members of the connected Slack are matched to people in zerosoft by email; guests and people from other organizations show up by name. A request marked as a duplicate gets one note in its thread, and the thread stops getting updates.',
      es: 'Ya podés configurar de nuevo canales para pedidos desde Slack. Un canal es de un solo workspace: si varios workspaces conectan el mismo Slack, el segundo no puede elegir un canal que ya usa el primero. Un canal privado lo configura un admin del workspace que vinculó su cuenta de Slack en Ajustes de Track, Avisos, y está en el canal, y deja de recibir pedidos si esa persona sale del canal o deja de ser admin. Solo los miembros plenos del Slack conectado se reconocen por email como personas de zerosoft; los invitados y la gente de otras organizaciones aparecen por su nombre. Un pedido marcado como duplicado recibe un aviso en su hilo, y el hilo deja de recibir novedades.',
      pt: 'Você pode configurar de novo canais para pedidos pelo Slack. Um canal é de um só workspace: se vários workspaces conectam o mesmo Slack, o segundo não pode escolher um canal que o primeiro já usa. Um canal privado é configurado por um admin do workspace que vinculou sua conta do Slack em Ajustes do Track, Avisos, e está no canal, e deixa de receber pedidos se essa pessoa sair do canal ou deixar de ser admin. Só os membros plenos do Slack conectado são reconhecidos por e-mail como pessoas do zerosoft; convidados e pessoas de outras organizações aparecem pelo nome. Um pedido marcado como duplicado recebe um aviso na thread, e a thread deixa de receber novidades.',
    },
  ],
} satisfies ChangelogEntry;
