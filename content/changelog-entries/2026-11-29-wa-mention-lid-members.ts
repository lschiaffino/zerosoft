import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-wa-mention-lid-members',
  date: '2026-11-29',
  title: {
    en: 'Lines and Inbox: mention group members without a visible number',
    es: 'Lines e Inbox: mencioná a quien no tiene el número visible en un grupo',
    pt: 'Lines e Inbox: mencione quem não tem o número visível em um grupo',
  },
  items: [
    {
      product: 'groups',
      en: 'In a WhatsApp group, @ now also lists the members who only show up with WhatsApp\'s private id, by the name in the line\'s contacts. The mention goes out the way WhatsApp writes it, so the person gets notified, and the message shows their name. Their number is never shown, also to people who don\'t see numbers. Members without any known name, and lines connected through WAHA, are not covered yet.',
      es: 'En un grupo de WhatsApp, el @ ahora también lista a quienes solo aparecen con el id privado de WhatsApp, con el nombre de los contactos de la línea. La mención sale como la escribe WhatsApp, así a la persona le llega el aviso, y el mensaje muestra su nombre. Su número nunca se muestra, tampoco a quien no ve teléfonos. Todavía no aparecen quienes no tienen ningún nombre conocido, ni en las líneas conectadas por WAHA.',
      pt: 'Em um grupo de WhatsApp, o @ agora também lista quem só aparece com o id privado do WhatsApp, com o nome dos contatos da linha. A menção sai como o WhatsApp escreve, então a pessoa recebe o aviso, e a mensagem mostra o nome dela. O número dela nunca aparece, nem para quem não vê telefones. Ainda não aparece quem não tem nenhum nome conhecido, nem nas linhas conectadas pelo WAHA.',
    },
    {
      product: 'inbox',
      en: 'The same in your WhatsApp groups: members without a visible number can be mentioned by name, in the message field, in photo, video and document captions and in messages sent later.',
      es: 'Lo mismo en tus grupos de WhatsApp: podés mencionar por su nombre a quien no tiene el número visible, en el campo del mensaje, en el pie de fotos, videos y documentos y en los mensajes programados.',
      pt: 'O mesmo nos seus grupos de WhatsApp: dá para mencionar pelo nome quem não tem o número visível, no campo da mensagem, na legenda de fotos, vídeos e documentos e nas mensagens agendadas.',
    },
  ],
} satisfies ChangelogEntry;
