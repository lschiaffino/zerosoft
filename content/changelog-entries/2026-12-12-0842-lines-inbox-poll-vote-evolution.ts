import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-0842-lines-inbox-poll-vote-evolution',
  date: '2026-12-12',
  title: {
    en: 'Lines and Inbox: vote in WhatsApp polls on lines connected by QR',
    es: 'Lines e Inbox: votar en encuestas de WhatsApp en las líneas conectadas por QR',
    pt: 'Lines e Inbox: votar em enquetes do WhatsApp nas linhas conectadas por QR',
  },
  items: [
    {
      product: 'groups',
      en: 'On lines connected by QR, tap an option in a WhatsApp poll to vote as the line, like on the phone. Tap another to change your vote, or the same one to take it back. It needs our WhatsApp server updated; until then, the first vote goes back and the poll shows the note to vote from the phone. Not tried with a real phone yet.',
      es: 'En las líneas conectadas por QR, tocá una opción de una encuesta de WhatsApp para votar como la línea, como en el teléfono. Tocá otra para cambiar el voto, o la misma para sacarlo. Necesita nuestro servidor de WhatsApp actualizado; hasta entonces, el primer voto vuelve atrás y la encuesta muestra el aviso para votar desde el teléfono. Todavía no está probado con un teléfono real.',
      pt: 'Nas linhas conectadas por QR, toque numa opção de uma enquete do WhatsApp para votar como a linha, como no celular. Toque em outra para mudar o voto, ou na mesma para tirá-lo. Precisa do nosso servidor de WhatsApp atualizado; até lá, o primeiro voto volta atrás e a enquete mostra o aviso para votar pelo celular. Ainda não foi testado com um celular real.',
    },
    {
      product: 'inbox',
      en: 'The same in the WhatsApp chats of Inbox: polls are no longer read-only.',
      es: 'Lo mismo en los chats de WhatsApp de Inbox: las encuestas ya no son solo para mirar.',
      pt: 'O mesmo nas conversas do WhatsApp do Inbox: as enquetes não são mais só para ver.',
    },
  ],
} satisfies ChangelogEntry;
