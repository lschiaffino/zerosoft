import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-2130-fewer-db-writes',
  date: '2026-12-10',
  title: {
    en: 'WhatsApp and background jobs write much less to the database',
    es: 'WhatsApp y los trabajos de fondo escriben mucho menos en la base',
    pt: 'WhatsApp e os trabalhos em segundo plano gravam muito menos no banco',
  },
  items: [
    {
      product: 'inbox',
      en: 'Typing, online and read-receipt updates from WhatsApp are saved only when something changed. The same update repeated every few seconds no longer rewrites the chat, and "typing…" still shows and refreshes as before.',
      es: 'Los avisos de WhatsApp de escribiendo, en línea y las tildes se guardan solo cuando algo cambió. El mismo aviso repetido cada pocos segundos ya no reescribe el chat, y "escribiendo…" se sigue viendo y renovando como antes.',
      pt: 'Os avisos do WhatsApp de digitando, online e os tiques de leitura são salvos só quando algo mudou. O mesmo aviso repetido a cada poucos segundos não regrava mais a conversa, e "digitando…" continua aparecendo e se renovando como antes.',
    },
    {
      product: 'groups',
      en: 'The same applies to every line: repeated typing and online updates and repeated read receipts no longer write anything. Files waiting on a disconnected line stay queued without being rescheduled, and download as soon as you reconnect it.',
      es: 'Lo mismo en cada línea: los avisos repetidos de escribiendo y en línea y las tildes repetidas ya no escriben nada. Los archivos que esperan en una línea desvinculada quedan en la cola sin reprogramarse y se bajan apenas la volvés a vincular.',
      pt: 'O mesmo em cada linha: avisos repetidos de digitando e online e tiques repetidos não gravam mais nada. Os arquivos que esperam numa linha desconectada ficam na fila sem serem reagendados e baixam assim que você a reconecta.',
    },
    {
      product: 'platform',
      en: 'The status page, the WhatsApp webhooks and the GitHub and Vercel sync only write when something changed. The status page shows the same states, bars and uptime as before.',
      es: 'La página de estado, los webhooks de WhatsApp y la sincronización con GitHub y Vercel solo escriben cuando algo cambió. La página de estado muestra los mismos estados, barras y disponibilidad que antes.',
      pt: 'A página de status, os webhooks do WhatsApp e a sincronização com GitHub e Vercel só gravam quando algo mudou. A página de status mostra os mesmos estados, barras e disponibilidade de antes.',
    },
  ],
} satisfies ChangelogEntry;
