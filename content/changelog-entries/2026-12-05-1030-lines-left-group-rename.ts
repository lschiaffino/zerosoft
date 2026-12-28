import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-1030-lines-left-group-rename',
  date: '2026-12-05',
  title: {
    en: 'Lines and Inbox: a group you left keeps its name',
    es: 'Lines e Inbox: un grupo del que saliste conserva su nombre',
    pt: 'Lines e Inbox: um grupo de que você saiu mantém o nome',
  },
  items: [
    {
      product: 'groups',
      en: 'Once the number has left a WhatsApp group, changing its name or description from the app, the API or MCP answers that the number already left the group (error group_left), and nothing changes. Before, the change was attempted and could fail with a generic error. On the group page, the name and description fields are now read-only for a group you left.',
      es: 'Cuando el número ya salió de un grupo de WhatsApp, cambiarle el nombre o la descripción desde la app, la API o el MCP responde que el número ya salió del grupo (error group_left) y no cambia nada. Antes se intentaba y podía fallar con un error genérico. En la página del grupo, el nombre y la descripción de un grupo del que saliste quedan de solo lectura.',
      pt: 'Quando o número já saiu de um grupo do WhatsApp, mudar o nome ou a descrição pelo app, pela API ou pelo MCP responde que o número já saiu do grupo (erro group_left) e nada muda. Antes a mudança era tentada e podia falhar com um erro genérico. Na página do grupo, o nome e a descrição de um grupo de que você saiu ficam somente leitura.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox: a group you left cannot be renamed.',
      es: 'Lo mismo en Inbox: un grupo del que saliste no se puede renombrar.',
      pt: 'O mesmo no Inbox: um grupo de que você saiu não pode ser renomeado.',
    },
  ],
} satisfies ChangelogEntry;
