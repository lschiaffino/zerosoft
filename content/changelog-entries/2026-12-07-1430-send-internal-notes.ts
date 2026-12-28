import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-1430-send-internal-notes',
  date: '2026-12-07',
  title: {
    en: 'Send: an internal note on each document',
    es: 'Send: una nota interna en cada documento',
    pt: 'Send: uma nota interna em cada documento',
  },
  items: [
    {
      product: 'send',
      en: 'Each document has an internal note above its tabs, for context like who it went to or what changed in this version. It saves when you leave the field, Esc discards what you typed, and it holds up to 2,000 characters. Only people in the workspace who can see the document read it. People who open a link never see it.',
      es: 'Cada documento tiene una nota interna arriba de las pestañas, para contexto como a quién se mandó o qué cambió en esta versión. Se guarda al salir del campo, Esc descarta lo escrito y entran hasta 2.000 caracteres. La leen solo las personas del workspace que ven el documento. Quien abre un link nunca la ve.',
      pt: 'Cada documento tem uma nota interna acima das abas, para contexto como para quem foi enviado ou o que mudou nesta versão. Ela é salva ao sair do campo, Esc descarta o que foi digitado e cabem até 2.000 caracteres. Só as pessoas do workspace que veem o documento leem. Quem abre um link nunca vê.',
    },
    {
      product: 'send',
      en: 'The first line of the note shows under the title in the document list, and the list search and Cmd+K also find documents by their note.',
      es: 'La primera línea de la nota aparece bajo el título en la lista de documentos, y la búsqueda de la lista y Cmd+K también encuentran documentos por su nota.',
      pt: 'A primeira linha da nota aparece abaixo do título na lista de documentos, e a busca da lista e o Cmd+K também encontram documentos pela nota.',
    },
  ],
} satisfies ChangelogEntry;
