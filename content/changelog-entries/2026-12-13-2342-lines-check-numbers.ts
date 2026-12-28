import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-2342-lines-check-numbers',
  date: '2026-12-13',
  title: {
    en: 'Lines: check which numbers in a list have WhatsApp before a broadcast',
    es: 'Lines: comprobá qué números de una lista tienen WhatsApp antes de un envío masivo',
    pt: 'Lines: verifique quais números de uma lista têm WhatsApp antes de um envio em massa',
  },
  items: [
    {
      product: 'groups',
      en: 'A new broadcast has Add by phone number: paste up to 100 numbers from a spreadsheet and see which ones have WhatsApp on the chosen line, without sending anything to anyone. Copy the ones that do not have it, and add the rest as recipients in one click: their chats open like New chat. Works on lines connected by QR with Evolution; the Meta Cloud API and WAHA do not offer the check.',
      es: 'Un envío masivo nuevo tiene Agregar por número: pegá hasta 100 números de una planilla y mirá cuáles tienen WhatsApp en la línea elegida, sin mandarle nada a nadie. Copiá los que no lo tienen y sumá el resto como destinatarios con un clic: sus chats se abren como en Chat nuevo. Anda en líneas conectadas por QR con Evolution; la Cloud API de Meta y WAHA no ofrecen la comprobación.',
      pt: 'Um novo envio em massa tem Adicionar por número: cole até 100 números de uma planilha e veja quais têm WhatsApp na linha escolhida, sem enviar nada a ninguém. Copie os que não têm e some o resto como destinatários com um clique: as conversas abrem como em Nova conversa. Funciona em linhas conectadas por QR com Evolution; a Cloud API da Meta e o WAHA não oferecem a verificação.',
    },
  ],
} satisfies ChangelogEntry;
