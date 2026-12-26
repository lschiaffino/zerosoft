import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-0938-lines-remind-if-no-reply',
  date: '2026-12-17',
  title: {
    en: 'Lines: remind me only if they do not reply',
    es: 'Lines: recordame solo si no responde',
    pt: 'Lines: me lembre só se não responder',
  },
  items: [
    {
      product: 'groups',
      en: 'Like Front, and like the reminder Inbox already has: a task from a chat or a message has an Only if they don’t reply box. If the chat writes after you created it, the task is marked done with Done: they replied, and nobody gets the reminder. In a group, any member counts.',
      es: 'Como Front, y como el recordatorio que ya tiene Inbox: una tarea desde un chat o un mensaje tiene la casilla Solo si no responde. Si el chat escribe después de crearla, la tarea queda hecha con Hecha: respondió y nadie recibe el aviso. En un grupo cuenta cualquier miembro.',
      pt: 'Como o Front, e como o lembrete que o Inbox já tem: uma tarefa de uma conversa ou mensagem tem a caixa Só se não responder. Se a conversa escrever depois de criada, a tarefa fica concluída com Concluída: respondeu e ninguém recebe o aviso. Num grupo, vale qualquer membro.',
    },
  ],
} satisfies ChangelogEntry;
