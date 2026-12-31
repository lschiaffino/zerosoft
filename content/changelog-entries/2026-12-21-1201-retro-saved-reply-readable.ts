import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-1201-retro-saved-reply-readable',
  date: '2026-12-21',
  title: {
    en: 'Lines and Inbox: saved replies readable in the Retro look',
    es: 'Lines e Inbox: las respuestas guardadas se leen en el aspecto Retro',
    pt: 'Lines e Inbox: as respostas salvas ficam legíveis na aparência Retro',
  },
  items: [
    {
      product: 'groups',
      en: 'In the Retro look, the highlighted quick reply in the / list showed its text and file name in dark gray on the blue selection. They now show in white, like its name.',
      es: 'En el aspecto Retro, la respuesta rápida marcada en la lista de / mostraba su texto y el nombre del archivo en gris oscuro sobre la selección azul. Ahora se ven en blanco, como su nombre.',
      pt: 'Na aparência Retro, a resposta rápida marcada na lista de / mostrava o texto e o nome do arquivo em cinza escuro sobre a seleção azul. Agora aparecem em branco, como o nome.',
    },
    {
      product: 'inbox',
      en: 'In the Retro look, the highlighted snippet in the ; list had a white title on a gray background. The whole row now takes the selection color, with its title, text and file readable.',
      es: 'En el aspecto Retro, el snippet marcado en la lista de ; tenía el título blanco sobre fondo gris. Ahora toda la fila toma el color de la selección y se leen el título, el texto y el archivo.',
      pt: 'Na aparência Retro, o snippet marcado na lista de ; tinha o título branco sobre fundo cinza. Agora a linha inteira fica com a cor da seleção e o título, o texto e o arquivo ficam legíveis.',
    },
  ],
} satisfies ChangelogEntry;
