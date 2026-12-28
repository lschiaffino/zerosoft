import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1520-lines-inbox-promise-them',
  date: '2026-12-25',
  title: {
    en: 'Lines and Inbox: a reminder for what they promised you',
    es: 'Lines e Inbox: un recordatorio para lo que te prometieron',
    pt: 'Lines e Inbox: um lembrete para o que prometeram a você',
  },
  items: [
    {
      product: 'groups',
      en: 'In a 1:1 chat, when the last message is from the other person and promises something for a date, such as "I will send the plans tomorrow", the card above the field says They promised. Remind me creates a chat task due at 5 PM that day, so you can check it arrived.',
      es: 'En un chat 1:1, cuando el último mensaje es de la otra persona y promete algo para una fecha, como "mañana te paso los planos", la tarjeta de arriba del campo dice Te prometió. Recordarme crea una tarea del chat para las 17 de ese día, para fijarte si llegó.',
      pt: 'Numa conversa 1:1, quando a última mensagem é da outra pessoa e promete algo para uma data, como "amanhã te mando as plantas", o cartão acima do campo diz Prometeram a você. Lembrar cria uma tarefa da conversa para as 17h desse dia, para você ver se chegou.',
    },
    {
      product: 'inbox',
      en: 'The same in email and WhatsApp threads: Remind me sets the thread reminder for 5 PM that day, and it clears itself if they write before. Newsletters and automated emails never show it.',
      es: 'Lo mismo en los hilos de correo y de WhatsApp: Recordarme deja el recordatorio del hilo para las 17 de ese día, y se va solo si escriben antes. Los boletines y los correos automáticos no la muestran nunca.',
      pt: 'O mesmo nas conversas de email e de WhatsApp: Lembrar deixa o lembrete da conversa para as 17h desse dia, e ele some sozinho se a pessoa escrever antes. Newsletters e e-mails automáticos nunca mostram o cartão.',
    },
  ],
} satisfies ChangelogEntry;
