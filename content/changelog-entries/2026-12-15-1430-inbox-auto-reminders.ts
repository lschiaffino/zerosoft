import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-1430-inbox-auto-reminders',
  date: '2026-12-15',
  title: {
    en: 'Inbox: automatic reminders for emails that ask something',
    es: 'Inbox: recordatorios automáticos para los correos que preguntan algo',
    pt: 'Inbox: lembretes automáticos para os e-mails que perguntam algo',
  },
  items: [
    {
      product: 'inbox',
      en: 'In Settings › Accounts, each Gmail or Outlook account can remind you after 1, 2, 3 or 7 days (off by default). With it on, an email you send from Inbox that asks something, with a question or a request like "let me know", leaves the thread with Remind me if there is no reply. A notice says when, with Undo. If they answer before, the reminder clears by itself, and one you set by hand stays as it was. Scheduled emails get it when they go out.',
      es: 'En Ajustes › Cuentas, cada cuenta de Gmail u Outlook puede recordarte a los 1, 2, 3 o 7 días (apagado por defecto). Prendido, un correo que mandás desde Inbox y pregunta algo, con una pregunta o un pedido como "avisame", deja el hilo con Recordame si no contesta. Un aviso dice para cuándo, con Deshacer. Si contestan antes, el recordatorio se borra solo, y uno que pusiste a mano queda como estaba. Los correos programados lo dejan cuando salen.',
      pt: 'Em Configurações › Contas, cada conta do Gmail ou do Outlook pode lembrar você depois de 1, 2, 3 ou 7 dias (desligado por padrão). Ligado, um e-mail que você envia pelo Inbox e pergunta algo, com uma pergunta ou um pedido como "me avise", deixa a conversa com Lembrar se não responder. Um aviso diz para quando, com Desfazer. Se responderem antes, o lembrete some sozinho, e um que você pôs à mão fica como estava. Os e-mails agendados deixam o lembrete quando saem.',
    },
  ],
} satisfies ChangelogEntry;
