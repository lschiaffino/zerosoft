import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-0254-inbox-reply-bcc',
  date: '2026-12-15',
  title: {
    en: 'Inbox: move someone to Bcc when you reply',
    es: 'Inbox: pasar a alguien a Cco al responder',
    pt: 'Inbox: passar alguém para Cco ao responder',
  },
  items: [
    {
      product: 'inbox',
      en: 'When someone introduces you by email, you can now move them to Bcc in your reply, like Instant Intro in Superhuman. The Bcc menu above the reply field lists everyone the reply goes to; pick the person and they leave To and Cc, get your reply as a hidden copy, and a line such as "(Moving Ana to Bcc)" goes at the top of your text so the others know. Pick Nobody to undo it. Works with Gmail and Outlook accounts. A reply with someone in Bcc is sent right away: scheduling it is off until you pick Nobody.',
      es: 'Cuando alguien te presenta por correo, ahora podés pasarlo a Cco en tu respuesta, como el Instant Intro de Superhuman. El menú Cco sobre el campo de respuesta lista a todos los que reciben la respuesta; elegís a la persona, sale de Para y Cc, recibe tu respuesta como copia oculta, y arriba del texto va un renglón como "(Paso a Ana a Cco)" para que los demás lo sepan. Nadie lo deshace. Anda con cuentas de Gmail y de Outlook. Una respuesta con alguien en Cco sale en el momento: programarla queda apagado hasta que elegís Nadie.',
      pt: 'Quando alguém apresenta você por e-mail, agora dá para passar essa pessoa para Cco na sua resposta, como o Instant Intro do Superhuman. O menu Cco acima do campo de resposta lista todos que recebem a resposta; escolha a pessoa e ela sai de Para e Cc, recebe sua resposta como cópia oculta, e uma linha como "(Passando Ana para Cco)" vai no topo do texto para os outros saberem. Ninguém desfaz. Funciona com contas do Gmail e do Outlook. Uma resposta com alguém em Cco sai na hora: agendar fica desligado até você escolher Ninguém.',
    },
  ],
} satisfies ChangelogEntry;
