import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-1509-track-msteams',
  date: '2026-12-14',
  title: {
    en: 'Track: Microsoft Teams channels',
    es: 'Track: canales de Microsoft Teams',
    pt: 'Track: canais do Microsoft Teams',
  },
  items: [
    {
      product: 'track',
      en: 'Track settings, Integrations has a Microsoft Teams section. Add a Teams channel to a team with the webhook URL from Workflows and pick the events (issue created, status changed, completed, comments): each one arrives as a card with a link to the issue, and Send test checks the channel. To create issues from Teams, set up an outgoing webhook with the callback URL Track shows and paste its security token: mentioning Track with a title creates the issue in the team you chose and replies in the thread with the link.',
      es: 'Los ajustes de Track, Integraciones, tienen una sección Microsoft Teams. Sumá un canal de Teams a un team con la URL del webhook de Workflows y elegí los eventos (issue creado, cambio de estado, completado, comentarios): cada uno llega como una tarjeta con link al issue, y Mandar prueba verifica el canal. Para crear issues desde Teams, armá un outgoing webhook con la URL de callback que muestra Track y pegá su token de seguridad: mencionar a Track con un título crea el issue en el team elegido y responde en el hilo con el link.',
      pt: 'As configurações do Track, Integrações, têm uma seção Microsoft Teams. Adicione um canal do Teams a um team com a URL do webhook do Workflows e escolha os eventos (issue criado, mudança de status, concluído, comentários): cada um chega como um cartão com link para o issue, e Enviar teste confere o canal. Para criar issues pelo Teams, configure um outgoing webhook com a URL de callback que o Track mostra e cole o token de segurança: mencionar o Track com um título cria o issue no team escolhido e responde na conversa com o link.',
    },
  ],
} satisfies ChangelogEntry;
