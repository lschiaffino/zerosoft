import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-lines-group-photo',
  date: '2026-12-08',
  title: {
    en: 'Lines: change the group photo from the photo itself, like WhatsApp Web',
    es: 'Lines: la foto del grupo se cambia desde la foto, como en WhatsApp Web',
    pt: 'Lines: a foto do grupo muda pela própria foto, como no WhatsApp Web',
  },
  items: [
    {
      product: 'groups',
      en: 'In the chat info of a group, hovering the big photo says "Change group photo", and a click opens View photo, Upload photo and Remove photo, like WhatsApp Web and Inbox. The new photo goes to WhatsApp and shows at once, and View photo opens it in large. If the group only lets admins edit its info and your line is a regular member, the photo is only shown. The separate Add photo row is gone from the chat panel.',
      es: 'En la info de un grupo, al pasar el mouse por la foto grande dice "Cambiar la foto del grupo", y un clic abre Ver la foto, Subir una foto y Sacar la foto, como en WhatsApp Web e Inbox. La foto nueva va a WhatsApp y se ve enseguida, y Ver la foto la abre en grande. Si el grupo solo deja editar la info a los admins y tu línea es un miembro común, la foto solo se muestra. La fila aparte de Agregar foto ya no está en el panel del chat.',
      pt: 'Nas informações de um grupo, ao passar o mouse pela foto grande aparece "Mudar a foto do grupo", e um clique abre Ver a foto, Carregar foto e Remover foto, como no WhatsApp Web e no Inbox. A foto nova vai para o WhatsApp e aparece na hora, e Ver a foto abre em tamanho grande. Se o grupo só deixa admins editarem as informações e a sua linha é um membro comum, a foto só é mostrada. A linha separada de Adicionar foto saiu do painel da conversa.',
    },
  ],
} satisfies ChangelogEntry;
