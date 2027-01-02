import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-2130-inbox-lines-sent-webhooks',
  date: '2027-01-01',
  title: {
    en: 'Webhooks can now also fire for messages and reactions you send',
    es: 'Los webhooks ahora también pueden avisar de los mensajes y reacciones que mandás',
    pt: 'Os webhooks agora também podem avisar das mensagens e reações que você envia',
  },
  items: [
    {
      product: 'inbox',
      en: 'Your personal Inbox webhooks can now also get inbox.message.sent, for every message your account sends, from zerosoft, the API, the MCP, the assistant, a scheduled send or your phone. Each message arrives once, with sentVia saying where it came from and apiKeyId saying which key sent it. They can also get inbox.reaction.received and inbox.reaction.sent when a reaction is added, changed or removed. With excludeOwnApiKey, a webhook skips what its own key sends, so an agent does not answer itself. You choose these events; a webhook that does not pick them still gets only incoming messages.',
      es: 'Tus webhooks personales de Inbox ahora también pueden recibir inbox.message.sent, por cada mensaje que manda tu cuenta, desde zerosoft, la API, el MCP, el asistente, un programado o tu teléfono. Cada mensaje llega una sola vez, con sentVia que dice desde dónde salió y apiKeyId que dice qué key lo mandó. También pueden recibir inbox.reaction.received e inbox.reaction.sent cuando se pone, cambia o saca una reacción. Con excludeOwnApiKey, un webhook saltea lo que manda su propia key, así un agente no se contesta a sí mismo. Estos eventos los elegís vos; un webhook que no los elige sigue recibiendo solo los mensajes que entran.',
      pt: 'Seus webhooks pessoais do Inbox agora também podem receber inbox.message.sent, para cada mensagem que sua conta envia, pelo zerosoft, a API, o MCP, o assistente, um agendado ou o seu celular. Cada mensagem chega uma vez só, com sentVia dizendo de onde saiu e apiKeyId dizendo qual key enviou. Também podem receber inbox.reaction.received e inbox.reaction.sent quando uma reação é colocada, trocada ou removida. Com excludeOwnApiKey, um webhook ignora o que a própria key envia, assim um agente não responde a si mesmo. Você escolhe esses eventos; um webhook que não os escolhe continua recebendo só as mensagens que chegam.',
    },
    {
      product: 'groups',
      en: 'Lines webhooks have two new events, reaction received and reaction sent, for reactions added, changed or removed in your lines. The message sent event now also says where the message came from (sentVia: app, api, mcp, assistant or phone) and which API key sent it.',
      es: 'Los webhooks de Lines tienen dos eventos nuevos, reacción recibida y reacción enviada, para las reacciones que se ponen, cambian o sacan en tus líneas. El evento de mensaje enviado ahora también dice desde dónde salió (sentVia: app, api, mcp, assistant o phone) y qué key de la API lo mandó.',
      pt: 'Os webhooks do Lines têm dois eventos novos, reação recebida e reação enviada, para as reações colocadas, trocadas ou removidas nas suas linhas. O evento de mensagem enviada agora também diz de onde a mensagem saiu (sentVia: app, api, mcp, assistant ou phone) e qual key da API a enviou.',
    },
  ],
} satisfies ChangelogEntry;
