import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-2000-group-rename-inline',
  date: '2026-12-04',
  title: {
    en: 'Lines and Inbox: rename a WhatsApp group right in its info',
    es: 'Lines e Inbox: cambiá el nombre de un grupo de WhatsApp ahí mismo, en su info',
    pt: 'Lines e Inbox: mude o nome de um grupo do WhatsApp ali mesmo, nas informações',
  },
  items: [
    {
      product: 'groups',
      en: 'Open the group info and click its name, or the pencil next to it: write the new name, Enter saves and Esc leaves it as it was. The new name shows right away in the chat header, the list follows when WhatsApp takes it, the chat gets the "You changed the group name" line and the change goes to the chat history. If WhatsApp does not take it (for example, the group only lets admins edit its info and the number is not an admin), the name goes back and you see why. Before, Lines only renamed a group from the full group page.',
      es: 'Abrí la info del grupo y hacé clic en el nombre, o en el lápiz de al lado: escribí el nombre nuevo, Enter lo guarda y Esc lo deja como estaba. El nombre nuevo se ve enseguida en el encabezado del chat, la lista lo toma cuando WhatsApp lo acepta, el chat muestra "Cambiaste el nombre del grupo" y el cambio queda en el historial del chat. Si WhatsApp no lo acepta (por ejemplo, el grupo solo deja editar la info a los admins y el número no es admin), vuelve el nombre de antes y te dice por qué. Antes Lines solo cambiaba el nombre desde la página completa del grupo.',
      pt: 'Abra as informações do grupo e clique no nome, ou no lápis ao lado: escreva o nome novo, Enter salva e Esc deixa como estava. O nome novo aparece na hora no cabeçalho da conversa, a lista acompanha quando o WhatsApp aceita, a conversa mostra "Você mudou o nome do grupo" e a mudança fica no histórico da conversa. Se o WhatsApp não aceita (por exemplo, o grupo só deixa os admins editarem as informações e o número não é admin), o nome volta e você vê o motivo. Antes o Lines só mudava o nome pela página completa do grupo.',
    },
    {
      product: 'inbox',
      en: 'In the group info, a click on the name now edits it too (not only the pencil), and the new name shows in the header and the list right away instead of after WhatsApp answers. The edit buttons are bigger, easier to tap.',
      es: 'En la info del grupo, un clic en el nombre ahora también lo edita (no solo el lápiz), y el nombre nuevo se ve en el encabezado y en la lista enseguida, sin esperar a que conteste WhatsApp. Los botones para editar son más grandes, más fáciles de tocar.',
      pt: 'Nas informações do grupo, um clique no nome agora também edita (não só o lápis), e o nome novo aparece no cabeçalho e na lista na hora, sem esperar a resposta do WhatsApp. Os botões de editar estão maiores, mais fáceis de tocar.',
    },
  ],
} satisfies ChangelogEntry;
