import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-0041-relay-public',
  date: '2026-12-27',
  title: {
    en: 'Relay is open to everyone: send WhatsApp messages from your code',
    es: 'Relay ya está abierta para todos: mandá mensajes de WhatsApp desde tu código',
    pt: 'Relay está aberto para todos: envie mensagens de WhatsApp pelo seu código',
  },
  items: [
    {
      product: 'relay',
      en: 'Relay, the app for developers that sends WhatsApp messages through the numbers you connected in Lines, is now available in every workspace. From one place you get your number ids with a curl, Node.js or Python example, create and revoke API keys, try a send in the playground and see the exact request and response, manage webhooks with their delivery log, and check the messages of the last 7 days. A member only sees and sends from the numbers they see in Lines, and phones stay hidden for anyone who has them hidden there.',
      es: 'Relay, la app para desarrolladores que manda mensajes de WhatsApp por los números que conectaste en Lines, ya está disponible en todos los workspaces. Desde un solo lugar tenés los ids de tus números con un ejemplo en curl, Node.js o Python, creás y revocás API keys, probás un envío en el playground y ves el pedido y la respuesta exactos, manejás los webhooks con su registro de entregas y revisás los mensajes de los últimos 7 días. Un member ve y manda solo desde los números que ve en Lines, y los teléfonos siguen ocultos para quien los tiene ocultos ahí.',
      pt: 'O Relay, o app para desenvolvedores que envia mensagens de WhatsApp pelos números que você conectou no Lines, agora está disponível em todos os workspaces. Num só lugar você tem os ids dos seus números com um exemplo em curl, Node.js ou Python, cria e revoga chaves de API, testa um envio no playground e vê o pedido e a resposta exatos, gerencia os webhooks com o registro de entregas e confere as mensagens dos últimos 7 dias. Um member vê e envia só pelos números que vê no Lines, e os telefones continuam ocultos para quem os tem ocultos lá.',
    },
  ],
} satisfies ChangelogEntry;
