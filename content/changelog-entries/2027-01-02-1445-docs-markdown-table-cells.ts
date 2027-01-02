import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-docs-markdown-table-cells',
  date: '2027-01-02',
  title: {
    en: 'Docs: pasted Markdown tables keep bold, links and code',
    es: 'Docs: las tablas de Markdown pegadas conservan negrita, links y código',
    pt: 'Docs: tabelas de Markdown coladas mantêm negrito, links e código',
  },
  items: [
    {
      product: 'docs',
      en: 'When you pasted or imported a Markdown table (from an AI chat, GitHub or a Notion export), its cells showed the raw Markdown: **Ana** with the asterisks, [Site](https://…) as text and code between backticks. The cells now come in with their bold, italic, links and inline code, the same as if you had formatted them in the table.',
      es: 'Cuando pegabas o importabas una tabla de Markdown (de un chat de IA, de GitHub o de un export de Notion), las celdas mostraban el Markdown crudo: **Ana** con los asteriscos, [Sitio](https://…) como texto y el código entre comillas invertidas. Ahora las celdas llegan con su negrita, cursiva, links y código, igual que si les hubieras dado formato en la tabla.',
      pt: 'Quando você colava ou importava uma tabela de Markdown (de um chat de IA, do GitHub ou de um export do Notion), as células mostravam o Markdown cru: **Ana** com os asteriscos, [Site](https://…) como texto e o código entre crases. Agora as células chegam com negrito, itálico, links e código, igual a se você tivesse formatado na tabela.',
    },
  ],
} satisfies ChangelogEntry;
