import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-0855-inbox-team-can-reply',
  date: '2026-12-11',
  title: {
    en: 'Let a teammate reply in a thread you share',
    es: 'Dejá que alguien del equipo responda en un hilo que compartís',
    pt: 'Deixe alguém da equipe responder numa conversa que você compartilha',
  },
  items: [
    {
      product: 'inbox',
      en: 'When you share an email thread or a WhatsApp chat, tick "Can reply to the customer" in the share menu, or the "Can reply" box next to someone who already has it. They can then answer the customer from Shared with me, in that thread only, from your email account or WhatsApp line. You get a notice for each reply, and the Team tab shows who sent it.',
      es: 'Al compartir un hilo de correo o un chat de WhatsApp, marcá "Puede responder al cliente" en el menú de compartir, o la casilla "Puede responder" al lado de alguien que ya lo tiene. Esa persona le contesta al cliente desde Compartidos conmigo, solo en ese hilo, desde tu cuenta de correo o tu línea de WhatsApp. Te llega un aviso por cada respuesta, y la pestaña Equipo muestra quién la mandó.',
      pt: 'Ao compartilhar um e-mail ou uma conversa do WhatsApp, marque "Pode responder ao cliente" no menu de compartilhar, ou a caixa "Pode responder" ao lado de quem já tem acesso. Essa pessoa responde ao cliente em Compartilhados comigo, só nessa conversa, pela sua conta de e-mail ou sua linha de WhatsApp. Você recebe um aviso a cada resposta, e a aba Equipe mostra quem enviou.',
    },
    {
      product: 'inbox',
      en: 'The permission is checked on every send: untick it or stop sharing and the next reply is refused. Without it, teammates read, comment and leave reply drafts for you.',
      es: 'El permiso se revisa en cada envío: si desmarcás la casilla o dejás de compartir, la próxima respuesta no sale. Sin el permiso, el equipo lee, comenta y te deja borradores de respuesta.',
      pt: 'A permissão é verificada a cada envio: desmarque a caixa ou pare de compartilhar e a próxima resposta não sai. Sem a permissão, a equipe lê, comenta e deixa rascunhos de resposta para você.',
    },
  ],
} satisfies ChangelogEntry;
