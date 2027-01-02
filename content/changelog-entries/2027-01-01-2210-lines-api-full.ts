import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-2210-lines-api-full',
  date: '2027-01-01',
  title: {
    en: 'Lines API and MCP: files, reactions, forwarding and more',
    es: 'API y MCP de Lines: archivos, reacciones, reenviar y más',
    pt: 'API e MCP do Lines: arquivos, reações, encaminhar e mais',
  },
  items: [
    {
      product: 'groups',
      en: 'The Lines API now does what the message menu does. POST /api/v1/groups/uploads uploads a file (multipart, or the URL of a public file) to send it as media, with a caption or as a voice note. POST /api/v1/groups/messages/:id/actions reacts, edits, stars, pins, hides, forwards, votes and answers events; DELETE deletes for everyone; GET .../media downloads the file. Replies take replyToId. The Lines MCP gets message_action and delete_message, and send_message takes files and replies. Everything keeps the access of the person who created the key: their lines, their labels and hidden phone numbers.',
      es: 'La API de Lines ahora hace lo mismo que el menú del mensaje. POST /api/v1/groups/uploads sube un archivo (multipart, o la URL de un archivo público) para mandarlo como media, con pie o como nota de voz. POST /api/v1/groups/messages/:id/actions reacciona, edita, destaca, fija, oculta, reenvía, vota y responde eventos; DELETE borra para todos; GET .../media baja el archivo. Las respuestas aceptan replyToId. El MCP de Lines suma message_action y delete_message, y send_message manda archivos y respuestas. Todo con el acceso de quien creó la key: sus líneas, sus etiquetas y los teléfonos ocultos.',
      pt: 'A API do Lines agora faz o mesmo que o menu da mensagem. POST /api/v1/groups/uploads envia um arquivo (multipart, ou a URL de um arquivo público) para mandar como media, com legenda ou como mensagem de voz. POST /api/v1/groups/messages/:id/actions reage, edita, favorita, fixa, oculta, encaminha, vota e responde eventos; DELETE apaga para todos; GET .../media baixa o arquivo. As respostas aceitam replyToId. O MCP do Lines ganha message_action e delete_message, e send_message envia arquivos e respostas. Tudo com o acesso de quem criou a chave: as linhas, as etiquetas e os telefones ocultos.',
    },
  ],
} satisfies ChangelogEntry;
