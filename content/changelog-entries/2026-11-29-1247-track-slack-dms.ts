import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1247-track-slack-dms',
  date: '2026-11-29',
  title: {
    en: 'Track: your notifications as Slack direct messages',
    es: 'Track: tus avisos como mensajes directos de Slack',
    pt: 'Track: seus avisos como mensagens diretas do Slack',
  },
  items: [
    {
      product: 'track',
      en: 'If your workspace connected Slack, turn on Slack messages in Track settings, Notifications. Track finds your Slack account by your email, shows which account it will message, and sends each new notification as a direct message from the app with an Open in Track button. Choose what reaches Slack: issues assigned to you, mentions, comments, status changes, and reminders and SLA alerts. Each message goes only through the Slack of the workspace it belongs to, and only if you can still see what it is about when it is sent. If no Slack account uses your email, nothing is turned on. Self-hosted: turn on the Messages tab in your Slack app\'s App Home.',
      es: 'Si tu workspace conectó Slack, prendé los mensajes de Slack en Ajustes de Track, Avisos. Track encuentra tu cuenta de Slack por tu email, te muestra a qué cuenta va a escribir y te manda cada aviso nuevo como mensaje directo de la app, con un botón para abrirlo en Track. Elegí qué llega a Slack: issues que te asignan, menciones, comentarios, cambios de estado, y recordatorios y alertas de SLA. Cada mensaje sale solo por el Slack del workspace al que pertenece, y solo si todavía podés ver de qué se trata cuando se manda. Si ninguna cuenta de Slack usa tu email, no se prende nada. Self-host: prendé la pestaña Messages en App Home de tu app de Slack.',
      pt: 'Se o seu workspace conectou o Slack, ative as mensagens do Slack em Configurações do Track, Avisos. O Track encontra sua conta do Slack pelo seu email, mostra para qual conta vai escrever e envia cada aviso novo como mensagem direta do app, com um botão para abrir no Track. Escolha o que chega ao Slack: issues atribuídos a você, menções, comentários, mudanças de status, e lembretes e alertas de SLA. Cada mensagem sai só pelo Slack do workspace a que pertence, e só se você ainda puder ver do que se trata quando é enviada. Se nenhuma conta do Slack usa o seu email, nada é ativado. Self-host: ative a aba Messages no App Home do seu app do Slack.',
    },
  ],
} satisfies ChangelogEntry;
