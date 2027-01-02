import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-0500-chat-emoji-clip',
  date: '2027-01-02',
  title: {
    en: 'Chat: long names no longer end in a broken character',
    es: 'Chat: los nombres largos ya no terminan en un carácter roto',
    pt: 'Chat: nomes longos não terminam mais em um caractere quebrado',
  },
  items: [
    {
      product: 'chat',
      en: 'When a visitor name sent by your site, a pre-chat form answer or a custom snooze option was longer than the limit and an emoji fell right at the cut, it was saved with half the emoji and showed up as "�" in the inbox. Now the emoji is left out whole.',
      es: 'Cuando el nombre del visitante que manda tu sitio, una respuesta del formulario previo al chat o una opción propia de posponer pasaba el límite y justo en el corte había un emoji, se guardaba con medio emoji y en la bandeja aparecía "�". Ahora el emoji queda afuera entero.',
      pt: 'Quando o nome do visitante enviado pelo seu site, uma resposta do formulário pré-chat ou uma opção própria de adiar passava do limite e um emoji caía bem no corte, ele era salvo com meio emoji e aparecia como "�" na caixa de entrada. Agora o emoji fica de fora inteiro.',
    },
  ],
} satisfies ChangelogEntry;
