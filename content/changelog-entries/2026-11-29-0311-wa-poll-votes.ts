import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-wa-poll-votes',
  date: '2026-11-29',
  title: {
    en: 'Lines and Inbox: vote in WhatsApp polls from the app, with live counts',
    es: 'Lines e Inbox: votá en las encuestas de WhatsApp desde la app, con los votos en vivo',
    pt: 'Lines e Inbox: vote nas enquetes do WhatsApp pelo app, com os votos ao vivo',
  },
  items: [
    {
      product: 'groups',
      en: 'A poll in a chat shows how many votes each option has, updated as votes arrive, and View votes lists who picked what. Tap an option to vote as the line: your vote shows right away and stays counted once when WhatsApp confirms it. With one answer, tapping another option changes your vote and tapping the same one removes it; with several answers, each tap adds or removes that option. Anyone who can see the chat can vote; people who can’t see phone numbers see names or masked numbers. A vote counts toward the line’s per-minute send limit, like a message, and the chat’s audit log shows who voted for the line. Voting from the app works on WAHA lines. On Evolution, Meta Cloud API and sample lines the options stay disabled with a note to vote from the phone, and votes made there still show up. Tested with a simulated WhatsApp server, not yet with real WhatsApp.',
      es: 'Una encuesta en un chat muestra cuántos votos tiene cada opción, al día a medida que llegan, y Ver votos dice quién eligió qué. Tocá una opción para votar como la línea: tu voto se ve enseguida y cuenta una sola vez cuando WhatsApp lo confirma. Con una sola respuesta, tocar otra opción cambia tu voto y tocar la misma lo saca; con varias, cada toque suma o saca esa opción. Vota cualquiera que vea el chat; quien no ve los teléfonos ve nombres o números enmascarados. Un voto cuenta en el tope de envíos por minuto de la línea, como un mensaje, y el registro del chat dice quién votó por la línea. Votar desde la app anda en las líneas WAHA. En las líneas Evolution, de la Cloud API de Meta y de ejemplo las opciones quedan deshabilitadas con un aviso para votar desde el teléfono, y los votos que se hagan ahí se ven igual. Probado con un servidor de WhatsApp simulado, todavía no con WhatsApp real.',
      pt: 'Uma enquete numa conversa mostra quantos votos cada opção tem, atualizado conforme os votos chegam, e Ver votos mostra quem escolheu o quê. Toque numa opção para votar como a linha: seu voto aparece na hora e conta uma vez só quando o WhatsApp confirma. Com uma resposta só, tocar outra opção muda seu voto e tocar a mesma tira o voto; com várias, cada toque soma ou tira aquela opção. Quem vê a conversa pode votar; quem não vê os telefones vê nomes ou números mascarados. Um voto conta no limite de envios por minuto da linha, como uma mensagem, e o registro da conversa mostra quem votou pela linha. Votar pelo app funciona nas linhas WAHA. Nas linhas Evolution, da Cloud API da Meta e de exemplo as opções ficam desativadas com um aviso para votar pelo celular, e os votos feitos lá aparecem do mesmo jeito. Testado com um servidor de WhatsApp simulado, ainda não com WhatsApp real.',
    },
    {
      product: 'inbox',
      en: 'Polls in your WhatsApp chats now count the votes that arrive, with who voted, instead of only listing the options. Your linked WhatsApp can’t vote from the app yet (our WhatsApp server has no way to send a vote), so the options show disabled with a note to vote from the phone; your vote from the phone shows up here.',
      es: 'Las encuestas de tus chats de WhatsApp ahora cuentan los votos que llegan, con quién votó, en vez de mostrar solo las opciones. Tu WhatsApp vinculado todavía no puede votar desde la app (nuestro servidor de WhatsApp no tiene cómo mandar un voto), así que las opciones se ven deshabilitadas con un aviso para votar desde el teléfono; lo que votes en el teléfono se ve acá.',
      pt: 'As enquetes das suas conversas do WhatsApp agora contam os votos que chegam, com quem votou, em vez de só mostrar as opções. Seu WhatsApp vinculado ainda não consegue votar pelo app (nosso servidor de WhatsApp não tem como enviar um voto), então as opções aparecem desativadas com um aviso para votar pelo celular; o que você votar no celular aparece aqui.',
    },
  ],
} satisfies ChangelogEntry;
