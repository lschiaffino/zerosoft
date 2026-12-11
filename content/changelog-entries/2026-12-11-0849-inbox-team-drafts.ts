import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-0849-inbox-team-drafts',
  date: '2026-12-11',
  title: {
    en: 'Leave a reply draft in a shared thread',
    es: 'Dejá un borrador de respuesta en un hilo compartido',
    pt: 'Deixe um rascunho de resposta numa conversa compartilhada',
  },
  items: [
    {
      product: 'inbox',
      en: 'When a teammate shares an email thread or a WhatsApp chat with you, you can now write a reply draft for them in Shared with me. They get a notice, see it in the Team tab, edit it if they want and send it from their account. Nothing reaches the customer until they send it.',
      es: 'Cuando alguien del equipo te comparte un hilo de correo o un chat de WhatsApp, ahora podés escribirle un borrador de respuesta desde Compartidos conmigo. Le llega un aviso, lo ve en la pestaña Equipo, lo edita si quiere y lo manda desde su cuenta. Al cliente no le llega nada hasta que lo mande.',
      pt: 'Quando alguém da equipe compartilha com você um e-mail ou uma conversa do WhatsApp, agora você pode escrever um rascunho de resposta em Compartilhados comigo. A pessoa recebe um aviso, vê o rascunho na aba Equipe, edita se quiser e envia pela conta dela. Nada chega ao cliente até ela enviar.',
    },
    {
      product: 'inbox',
      en: 'The Team tab keeps a list of what went out from team drafts, with who wrote each reply and who sent it. Only the owner sees every draft; each teammate sees their own, and stopping sharing cuts their access to it.',
      es: 'La pestaña Equipo guarda la lista de lo que salió desde borradores del equipo, con quién escribió cada respuesta y quién la mandó. Solo quien es dueño ve todos los borradores; cada persona ve el suyo, y dejar de compartir le corta el acceso.',
      pt: 'A aba Equipe guarda a lista do que saiu a partir de rascunhos da equipe, com quem escreveu cada resposta e quem enviou. Só quem é dono vê todos os rascunhos; cada pessoa vê o seu, e parar de compartilhar corta o acesso dela.',
    },
  ],
} satisfies ChangelogEntry;
