import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-2215-relay-preview',
  date: '2026-12-25',
  title: {
    en: 'Relay: a messaging API for WhatsApp, in internal preview',
    es: 'Relay: una API de mensajería para WhatsApp, en vista previa interna',
    pt: 'Relay: uma API de mensagens para WhatsApp, em prévia interna',
  },
  items: [
    {
      product: 'relay',
      en: 'A new app for developers, as an alternative to Twilio that starts with WhatsApp. It works on the numbers you connected in Lines. The overview lists your numbers and gives you a curl, Node.js or Python example to send your first message; API keys are created and revoked there; the playground sends a message from the browser and shows the exact request, the response and the equivalent curl; webhooks show every delivery with its status, attempts and response code, with a test event and a retry; and the message log shows what went out and came in during the last 7 days. For now only our team can open it.',
      es: 'Una app nueva para desarrolladores, como alternativa a Twilio que empieza por WhatsApp. Funciona sobre los números que conectaste en Lines. El inicio lista tus números y te da un ejemplo en curl, Node.js o Python para mandar tu primer mensaje; las API keys se crean y se revocan ahí mismo; el playground manda un mensaje desde el navegador y muestra el pedido exacto, la respuesta y el curl equivalente; los webhooks muestran cada entrega con su estado, sus intentos y el código de respuesta, con un evento de prueba y un reintento; y el registro muestra lo que salió y entró en los últimos 7 días. Por ahora solo la abre nuestro equipo.',
      pt: 'Um app novo para desenvolvedores, como alternativa ao Twilio que começa pelo WhatsApp. Funciona sobre os números que você conectou no Lines. O início lista seus números e dá um exemplo em curl, Node.js ou Python para enviar sua primeira mensagem; as chaves de API são criadas e revogadas ali mesmo; o playground envia uma mensagem pelo navegador e mostra o pedido exato, a resposta e o curl equivalente; os webhooks mostram cada entrega com seu status, suas tentativas e o código de resposta, com um evento de teste e uma nova tentativa; e o registro mostra o que saiu e chegou nos últimos 7 dias. Por enquanto só a nossa equipe abre.',
    },
    {
      product: 'groups',
      en: 'The public API can now send a WhatsApp message to a phone in one request: POST /api/v1/groups/messages with the id of your number, the phone and the text. Before, you had to find the chat first. The key sends only from the numbers its owner sees in Lines.',
      es: 'La API pública ahora puede mandar un WhatsApp a un teléfono con un solo pedido: POST /api/v1/groups/messages con el id de tu número, el teléfono y el texto. Antes había que buscar primero el chat. La key manda solo desde los números que su dueño ve en Lines.',
      pt: 'A API pública agora pode enviar um WhatsApp a um telefone com um único pedido: POST /api/v1/groups/messages com o id do seu número, o telefone e o texto. Antes era preciso procurar o chat primeiro. A chave envia só pelos números que seu dono vê no Lines.',
    },
  ],
} satisfies ChangelogEntry;
