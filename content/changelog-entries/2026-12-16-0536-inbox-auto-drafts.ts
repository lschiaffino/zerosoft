import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-0536-inbox-auto-drafts',
  date: '2026-12-16',
  title: {
    en: 'Inbox: reply drafts written by AI',
    es: 'Inbox: borradores de respuesta escritos por la IA',
    pt: 'Inbox: rascunhos de resposta escritos pela IA',
  },
  items: [
    {
      product: 'inbox',
      en: 'Like Auto Drafts in Superhuman: turn on "Write reply drafts with AI" for an email account in Inbox settings, and when an email that asks something arrives, the AI leaves a reply draft in the thread, in your voice. Open the thread and it is in the composer, ready to review, change or delete. It is never sent on its own, never replaces something you were writing, and it skips newsletters and emails older than three days.',
      es: 'Como Auto Drafts de Superhuman: prendé "Escribir borradores de respuesta con IA" en una cuenta de correo en los ajustes de Inbox, y cuando llega un correo que pregunta algo, la IA deja un borrador de respuesta en el hilo, con tu voz. Abrís el hilo y está en el campo de escribir, para revisarlo, cambiarlo o borrarlo. Nunca sale solo, nunca reemplaza algo que estabas escribiendo, y saltea los boletines y los correos de más de tres días.',
      pt: 'Como o Auto Drafts do Superhuman: ligue "Escrever rascunhos de resposta com IA" numa conta de e-mail nas configurações do Inbox, e quando chega um e-mail que pergunta algo, a IA deixa um rascunho de resposta na conversa, com a sua voz. Abra a conversa e ele está no campo de escrever, para revisar, mudar ou apagar. Ele nunca sai sozinho, nunca substitui algo que você estava escrevendo, e pula newsletters e e-mails com mais de três dias.',
    },
  ],
} satisfies ChangelogEntry;
