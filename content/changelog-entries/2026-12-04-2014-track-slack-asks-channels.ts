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
      en: 'You can set up channels for requests from Slack again. A channel belongs to one workspace: if several workspaces connect the same Slack, the second one can’t pick a channel the first already uses, and then every channel needs a workspace admin who linked their Slack account in Track settings, Notifications, and is a member of the channel. Private channels always need that, and the settings only list private channels you are in. A channel stops taking requests and syncing its threads if that person leaves the channel, unlinks or stops being an admin, and its row in the team settings says it’s paused. Removing a channel also stops syncing the threads of its requests. Only full members of the connected Slack with a confirmed email are matched to people in zerosoft by email, for requests, thread replies, /track and Create Track issue; guests and people from other organizations show up by name. A request marked as a duplicate gets one note in its thread, and the thread stops getting updates.',
      es: 'Ya podés configurar de nuevo canales para pedidos desde Slack. Un canal es de un solo workspace: si varios workspaces conectan el mismo Slack, el segundo no puede elegir un canal que ya usa el primero, y desde ahí cada canal necesita un admin del workspace que vinculó su cuenta de Slack en Ajustes de Track, Avisos, y está en el canal. Los canales privados lo necesitan siempre, y los ajustes solo muestran los privados donde estás. Un canal deja de recibir pedidos y de sincronizar sus hilos si esa persona sale del canal, se desvincula o deja de ser admin, y su fila en los ajustes del equipo dice que está en pausa. Si quitás un canal, los hilos de sus pedidos también dejan de sincronizarse. Solo los miembros plenos del Slack conectado con el email confirmado se reconocen por email como personas de zerosoft, en pedidos, respuestas en hilos, /track y Create Track issue; los invitados y la gente de otras organizaciones aparecen por su nombre. Un pedido marcado como duplicado recibe un aviso en su hilo, y el hilo deja de recibir novedades.',
      pt: 'Você pode configurar de novo canais para pedidos pelo Slack. Um canal é de um só workspace: se vários workspaces conectam o mesmo Slack, o segundo não pode escolher um canal que o primeiro já usa, e a partir daí cada canal precisa de um admin do workspace que vinculou a conta do Slack em Ajustes do Track, Avisos, e está no canal. Canais privados sempre precisam disso, e os ajustes só mostram os privados em que você está. Um canal deixa de receber pedidos e de sincronizar as threads se essa pessoa sair do canal, desvincular a conta ou deixar de ser admin, e a linha dele nos ajustes da equipe diz que está em pausa. Remover um canal também faz as threads dos pedidos dele deixarem de sincronizar. Só os membros plenos do Slack conectado com o e-mail confirmado são reconhecidos por e-mail como pessoas do zerosoft, em pedidos, respostas em threads, /track e Create Track issue; convidados e pessoas de outras organizações aparecem pelo nome. Um pedido marcado como duplicado recebe um aviso na thread, e a thread deixa de receber novidades.',
    },
  ],
} satisfies ChangelogEntry;
