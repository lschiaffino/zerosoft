import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-2107-lines-faster',
  date: '2026-12-14',
  title: {
    en: 'Lines: chats open as soon as you click',
    es: 'Lines: los chats se abren apenas hacés clic',
    pt: 'Lines: as conversas abrem assim que você clica',
  },
  items: [
    {
      product: 'groups',
      en: 'Resting the pointer on a chat in the inbox loads it in the background, so the click shows it right away. If it was loaded a while ago, new messages and changes arrive a moment after it opens.',
      es: 'Al dejar el puntero sobre un chat de la bandeja se carga por detrás, así el clic lo muestra en el acto. Si se cargó hace un rato, los mensajes nuevos y los cambios llegan un momento después de abrirlo.',
      pt: 'Ao deixar o ponteiro sobre uma conversa da caixa ela carrega por trás, e o clique a mostra na hora. Se foi carregada há algum tempo, as mensagens novas e as mudanças chegam um instante depois de abrir.',
    },
  ],
} satisfies ChangelogEntry;
