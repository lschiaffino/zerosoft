import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-0410-inbox-quick-replies',
  date: '2026-12-15',
  title: {
    en: 'Inbox: quick replies for email',
    es: 'Inbox: respuestas rápidas para correos',
    pt: 'Inbox: respostas rápidas para e-mails',
  },
  items: [
    {
      product: 'inbox',
      en: 'When you click into the empty reply field of an email from someone else, Inbox now suggests three short replies above it, like Instant Reply in Superhuman: one that says yes, one that asks or proposes a next step, and one that declines politely. They follow the language of the email. Click one, or reach it with Shift+Tab and press Enter, and it goes into the field for you to edit before sending. Nothing is sent on its own.',
      es: 'Cuando entrás al campo de respuesta vacío de un correo de otra persona, Inbox ahora sugiere tres respuestas cortas arriba, como Instant Reply de Superhuman: una que dice que sí, una que pregunta o propone un paso siguiente y una que declina con amabilidad. Van en el idioma del correo. Hacé clic en una, o llegá con Shift+Tab y apretá Enter, y queda en el campo para que la edites antes de mandar. Nada sale solo.',
      pt: 'Quando você entra no campo de resposta vazio de um e-mail de outra pessoa, o Inbox agora sugere três respostas curtas acima dele, como o Instant Reply do Superhuman: uma que diz sim, uma que pergunta ou propõe um próximo passo e uma que recusa com educação. Elas seguem o idioma do e-mail. Clique em uma, ou chegue com Shift+Tab e aperte Enter, e ela vai para o campo para você editar antes de enviar. Nada é enviado sozinho.',
    },
  ],
} satisfies ChangelogEntry;
