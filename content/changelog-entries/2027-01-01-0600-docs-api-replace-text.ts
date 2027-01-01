import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-0600-docs-api-replace-text',
  date: '2027-01-01',
  title: {
    en: 'Docs API and MCP: change a few words without rewriting the page',
    es: 'API y MCP de Docs: cambiá unas palabras sin reescribir la página',
    pt: 'API e MCP do Docs: mude algumas palavras sem reescrever a página',
  },
  items: [
    {
      product: 'docs',
      en: 'Scripts and AI agents used to change a page by sending all of its Markdown back, which gave every block a new id, moved databases to the end and left comments without their text. Now PATCH /api/v1/docs/pages/:id takes replace, a list of find and with pairs, and the Docs MCP server has a replace_text tool. Only the text that matches changes, and blocks keep their formatting, comments and place. Each find has to appear exactly once unless you pass all, and if one isn’t found nothing changes. The zerosoft MCP’s update_doc_page takes replace too.',
      es: 'Los scripts y los agentes de IA cambiaban una página mandando todo su Markdown de vuelta. Eso le daba un id nuevo a cada bloque, mandaba las bases al final y dejaba los comentarios sin su texto. Ahora PATCH /api/v1/docs/pages/:id acepta replace, una lista de pares find y with, y el servidor MCP de Docs tiene la herramienta replace_text. Cambia solo el texto que coincide, y los bloques conservan su formato, sus comentarios y su lugar. Cada find tiene que aparecer una sola vez, salvo que pases all, y si uno no aparece no cambia nada. El update_doc_page del MCP de zerosoft también acepta replace.',
      pt: 'Scripts e agentes de IA mudavam uma página mandando todo o Markdown de volta. Isso dava um id novo a cada bloco, levava os bancos para o final e deixava os comentários sem o texto. Agora PATCH /api/v1/docs/pages/:id aceita replace, uma lista de pares find e with, e o servidor MCP do Docs tem a ferramenta replace_text. Só o texto que coincide muda, e os blocos mantêm formatação, comentários e lugar. Cada find precisa aparecer uma única vez, a menos que você passe all, e se um não aparecer nada muda. O update_doc_page do MCP do zerosoft também aceita replace.',
    },
  ],
} satisfies ChangelogEntry;
