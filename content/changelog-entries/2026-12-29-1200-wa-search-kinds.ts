import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-1200-wa-search-kinds',
  date: '2026-12-29',
  title: {
    en: 'Lines and Inbox: search by type, like WhatsApp',
    es: 'Lines e Inbox: buscar por tipo, como WhatsApp',
    pt: 'Lines e Inbox: pesquisar por tipo, como o WhatsApp',
  },
  items: [
    {
      product: 'groups',
      en: 'When you search the chat list, the WhatsApp search filters show below the field: Photos, Videos, Links, Audio and Documents. Pick one to see that type from every chat you can see, newest first, with photos and videos as a grid. What you type narrows it by text, file name or chat. Click one to open its chat at that message; Esc or the arrow takes you back to the chats.',
      es: 'Al buscar en la lista de chats, debajo del campo aparecen los filtros del buscador de WhatsApp: Fotos, Videos, Links, Audio y Documentos. Elegí uno para ver eso de todos los chats que ves, lo más nuevo primero, con las fotos y los videos en cuadrícula. Lo que escribís lo filtra por texto, nombre del archivo o chat. Un clic abre su chat en ese mensaje; Esc o la flecha vuelven a los chats.',
      pt: 'Ao pesquisar na lista de conversas, abaixo do campo aparecem os filtros da pesquisa do WhatsApp: Fotos, Vídeos, Links, Áudio e Documentos. Escolha um para ver esse tipo de todas as conversas que você vê, do mais novo ao mais antigo, com fotos e vídeos em grade. O que você digita filtra por texto, nome do arquivo ou conversa. Um clique abre a conversa nessa mensagem; Esc ou a seta voltam às conversas.',
    },
    {
      product: 'inbox',
      en: 'The same filters when you search your chats: Photos, Videos, Links, Audio and Documents from all your chats, with what you type as a filter. They use the has: search, so has:image still works in the field.',
      es: 'Los mismos filtros al buscar en tus chats: Fotos, Videos, Links, Audio y Documentos de todos tus chats, con lo que escribís como filtro. Usan la búsqueda con has:, así que has:image sigue andando en el campo.',
      pt: 'Os mesmos filtros ao pesquisar nas suas conversas: Fotos, Vídeos, Links, Áudio e Documentos de todas as suas conversas, com o que você digita como filtro. Usam a pesquisa com has:, então has:image continua funcionando no campo.',
    },
  ],
} satisfies ChangelogEntry;
