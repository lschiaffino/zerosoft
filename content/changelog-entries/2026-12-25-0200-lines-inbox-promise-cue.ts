import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-lines-inbox-promise-cue',
  date: '2026-12-25',
  title: {
    en: 'Lines and Inbox: a reminder for what you promised',
    es: 'Lines e Inbox: un recordatorio para lo que prometiste',
    pt: 'Lines e Inbox: um lembrete para o que você prometeu',
  },
  items: [
    {
      product: 'groups',
      en: 'When your last message in a chat promises something for a date, such as "I will send the plans tomorrow" or "te confirmo el viernes", a card above the message field shows the sentence and a Remind me button for that day. It creates a chat task due that morning, the same as Task from message. The X hides it for that message. It reads English, Spanish and Portuguese, skips questions and negations, and runs in your browser.',
      es: 'Cuando tu último mensaje en un chat promete algo para una fecha, como "mañana te paso los planos" o "I will send it on Friday", una tarjeta arriba del campo muestra la frase y un botón Recordarme para ese día. Crea una tarea del chat para esa mañana, la misma de Tarea desde el mensaje. La X la saca para ese mensaje. Entiende español, inglés y portugués, deja afuera las preguntas y las negaciones, y corre en tu navegador.',
      pt: 'Quando a sua última mensagem em uma conversa promete algo para uma data, como "amanhã te mando as plantas" ou "I will send it on Friday", um cartão acima do campo mostra a frase e um botão Lembrar para esse dia. Ele cria uma tarefa da conversa para aquela manhã, a mesma de Tarefa a partir da mensagem. O X esconde o cartão para essa mensagem. Entende português, espanhol e inglês, ignora perguntas e negações, e roda no seu navegador.',
    },
    {
      product: 'inbox',
      en: 'The same card shows up in email and WhatsApp threads: when the last message you sent promises something for a date, Remind me sets the thread reminder for that day, as Remind me in the thread header does, and the thread comes back to your inbox then if there is no reply.',
      es: 'La misma tarjeta aparece en los hilos de correo y de WhatsApp: cuando el último mensaje que mandaste promete algo para una fecha, Recordarme deja el recordatorio del hilo para ese día, como el Recordarme de arriba del hilo, y el hilo vuelve a tu bandeja ese día si no hubo respuesta.',
      pt: 'O mesmo cartão aparece nas conversas de email e de WhatsApp: quando a última mensagem que você enviou promete algo para uma data, Lembrar deixa o lembrete da conversa para esse dia, como o Lembrar do topo da conversa, e a conversa volta para a sua caixa nesse dia se não houver resposta.',
    },
  ],
} satisfies ChangelogEntry;
