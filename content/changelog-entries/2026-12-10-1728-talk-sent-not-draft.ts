import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-talk-sent-not-draft',
  date: '2026-12-10',
  title: {
    en: 'A message you sent in Talk no longer comes back as a draft',
    es: 'Un mensaje que mandaste en Talk ya no vuelve como borrador',
    pt: 'Uma mensagem que você enviou no Talk não volta mais como rascunho',
  },
  items: [
    {
      product: 'talk',
      en: 'If you pressed Enter right after typing and the send took a moment, the message was sent and also saved as a draft. It then showed in Drafts and sent and filled the message box again the next time you opened the channel. Sending now cancels that save. If a send fails, the text stays in the box and is kept as a draft.',
      es: 'Si apretabas Enter apenas terminabas de escribir y el envío tardaba un poco, el mensaje se mandaba y además quedaba guardado como borrador. Después aparecía en Borradores y programados y volvía al cuadro de texto la próxima vez que abrías el canal. Ahora mandar cancela ese guardado. Si el envío falla, el texto queda en el cuadro y se guarda como borrador.',
      pt: 'Se você apertava Enter logo depois de digitar e o envio demorava um pouco, a mensagem era enviada e também ficava salva como rascunho. Depois aparecia em Rascunhos e agendados e voltava para a caixa de texto na próxima vez que você abria o canal. Agora enviar cancela esse salvamento. Se o envio falhar, o texto fica na caixa e é guardado como rascunho.',
    },
  ],
} satisfies ChangelogEntry;
