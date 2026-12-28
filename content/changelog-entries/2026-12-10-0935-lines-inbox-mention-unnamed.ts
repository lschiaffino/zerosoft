import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-0935-lines-inbox-mention-unnamed',
  date: '2026-12-10',
  title: {
    en: 'Lines and Inbox: mention group members with no known name',
    es: 'Lines e Inbox: mencionar a miembros del grupo sin nombre conocido',
    pt: 'Lines e Inbox: mencionar membros do grupo sem nome conhecido',
  },
  items: [
    {
      product: 'groups',
      en: 'Typing @ in a WhatsApp group now also lists the members whose number is hidden and whose name we never got (they never wrote and WhatsApp did not send it), after the rest, as Member 1, Member 2 and so on, with their photo if there is one. Picking one sends a real WhatsApp mention, so they get notified, and the mention reads the same in the chat. Lines connected through WAHA list members with a hidden number too.',
      es: 'Al escribir @ en un grupo de WhatsApp ahora también aparecen los miembros con el número oculto de quienes nunca tuvimos el nombre (nunca escribieron y WhatsApp no lo mandó), después del resto, como Miembro 1, Miembro 2 y así, con su foto si tienen. Elegir uno manda una mención real de WhatsApp, así le llega el aviso, y la mención se lee igual en el chat. Las líneas conectadas por WAHA también listan a los miembros con el número oculto.',
      pt: 'Ao digitar @ em um grupo do WhatsApp agora também aparecem os membros com o número oculto cujo nome nunca recebemos (nunca escreveram e o WhatsApp não mandou), depois dos demais, como Membro 1, Membro 2 e assim por diante, com a foto se tiverem. Escolher um manda uma menção real do WhatsApp, e a pessoa recebe o aviso, e a menção se lê igual na conversa. As linhas conectadas pelo WAHA também listam os membros com o número oculto.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox: group members with a hidden number and no known name show up when you type @, as Member 1, Member 2 and so on, and the mention notifies them on WhatsApp.',
      es: 'Lo mismo en Inbox: los miembros del grupo con el número oculto y sin nombre conocido aparecen al escribir @, como Miembro 1, Miembro 2 y así, y la mención les avisa en WhatsApp.',
      pt: 'O mesmo no Inbox: os membros do grupo com o número oculto e sem nome conhecido aparecem ao digitar @, como Membro 1, Membro 2 e assim por diante, e a menção avisa essas pessoas no WhatsApp.',
    },
  ],
} satisfies ChangelogEntry;
