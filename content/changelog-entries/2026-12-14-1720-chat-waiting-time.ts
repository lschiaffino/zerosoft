import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-1720-chat-waiting-time',
  date: '2026-12-14',
  title: {
    en: 'Chat: each inbox row shows how long the visitor has been waiting',
    es: 'Chat: cada fila de la bandeja muestra hace cuánto espera el visitante',
    pt: 'Chat: cada linha da caixa mostra há quanto tempo o visitante espera',
  },
  items: [
    {
      product: 'chat',
      en: 'When the last message in a conversation is from the visitor, its inbox row now says how long they have been waiting for a reply, like "Waiting 12m" or "Waiting 3h". It counts from their first message after your last reply, the same rule as the "Waiting longest" sort, and works without SLA policies. Internal notes do not stop the clock.',
      es: 'Cuando el último mensaje de una conversación es del visitante, su fila en la bandeja ahora dice hace cuánto espera una respuesta, como "Espera 12m" o "Espera 3h". Cuenta desde su primer mensaje después de tu última respuesta, la misma regla que el orden "Espera más larga", y funciona sin políticas de SLA. Las notas internas no cortan la espera.',
      pt: 'Quando a última mensagem de uma conversa é do visitante, a linha dela na caixa agora mostra há quanto tempo ele espera uma resposta, como "Aguarda 12m" ou "Aguarda 3h". Conta a partir da primeira mensagem dele depois da sua última resposta, a mesma regra da ordem "Espera mais longa", e funciona sem políticas de SLA. Notas internas não interrompem a contagem.',
    },
  ],
} satisfies ChangelogEntry;
