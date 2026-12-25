import type { Localized, ParityRow, ParityStatus, ProductParity } from './types';

type L = [en: string, es: string, pt: string];
const loc = ([en, es, pt]: L): Localized => ({ en, es, pt });

function row(id: string, area: string, label: L, status: ParityStatus, opts: { detail?: L; competitorHas?: boolean; weight?: 1 | 2 } = {}): ParityRow {
  return {
    id,
    area,
    label: loc(label),
    ...(opts.detail ? { detail: loc(opts.detail) } : {}),
    status,
    competitorHas: opts.competitorHas ?? true,
    ...(opts.weight ? { weight: opts.weight } : {}),
  };
}

/**
 * Relay contra Twilio, empezando por WhatsApp. Relay es la capa para desarrolladores sobre lo que ya tiene Lines:
 * números, API v1 y webhooks. Benchmark: docs/benchmark/relay.md. Revisado contra el código de main el 2026-12-25.
 * Los ids son estables.
 */
const parity: ProductParity = {
  competitor: 'Twilio',
  lastReviewed: '2026-12-25',
  areas: [
    { id: 'send', label: loc(['Sending', 'Enviar', 'Enviar']) },
    { id: 'receive', label: loc(['Webhooks', 'Webhooks', 'Webhooks']) },
    { id: 'console', label: loc(['Developer console', 'Consola para desarrolladores', 'Console para desenvolvedores']) },
    { id: 'account', label: loc(['Account', 'Cuenta', 'Conta']) },
    { id: 'channels', label: loc(['Channels', 'Canales', 'Canais']) },
  ],
  rows: [
    // Enviar
    row('send-text', 'send', ['Send a WhatsApp text with one request', 'Mandar un WhatsApp de texto con un pedido', 'Enviar um WhatsApp de texto com um pedido'], 'have', {
      weight: 2,
      detail: ['POST /api/v1/groups/messages with the number id, the phone and the text', 'POST /api/v1/groups/messages con el id del número, el teléfono y el texto', 'POST /api/v1/groups/messages com o id do número, o telefone e o texto'],
    }),
    row('send-media', 'send', ['Send images, audio, video and documents', 'Mandar imágenes, audio, video y documentos', 'Enviar imagens, áudio, vídeo e documentos'], 'partial', {
      weight: 2,
      detail: [
        'Through the chat endpoint, with a file uploaded first. The request by phone only takes text',
        'Por el endpoint del chat, con un archivo subido antes. El pedido por teléfono solo lleva texto',
        'Pelo endpoint do chat, com um arquivo enviado antes. O pedido por telefone só leva texto',
      ],
    }),
    row('templates', 'send', ['Approved message templates', 'Plantillas de mensajes aprobadas', 'Modelos de mensagem aprovados'], 'missing', { weight: 2 }),
    row('message-status', 'send', ['Status of each message by API', 'Estado de cada mensaje por API', 'Status de cada mensagem pela API'], 'partial', {
      detail: [
        'The status comes in the answer and in the list of messages of a chat. There is no request for one message by id',
        'El estado viene en la respuesta y en la lista de mensajes de un chat. No hay un pedido por un mensaje por id',
        'O status vem na resposta e na lista de mensagens de um chat. Não há um pedido por uma mensagem pelo id',
      ],
    }),
    row('scheduled', 'send', ['Scheduled messages', 'Mensajes programados', 'Mensagens agendadas'], 'partial', {
      detail: ['Through broadcasts to chats that already exist', 'Por los envíos masivos a chats que ya existen', 'Pelos envios em massa a chats que já existem'],
    }),
    row('sender-pools', 'send', ['A pool of senders that picks the number for you', 'Un grupo de remitentes que elige el número por vos', 'Um grupo de remetentes que escolhe o número por você'], 'missing'),
    row('rate-limits', 'send', ['Limits per key and per number', 'Límites por key y por número', 'Limites por chave e por número'], 'have', {
      detail: ['100 requests per minute per key, 40 messages per minute per number', '100 pedidos por minuto por key, 40 mensajes por minuto por número', '100 pedidos por minuto por chave, 40 mensagens por minuto por número'],
    }),
    row('qr-numbers', 'send', ['Connect a number by QR, without a business API account', 'Conectar un número por QR, sin cuenta de la API de empresas', 'Conectar um número por QR, sem conta da API de empresas'], 'better', { competitorHas: false }),
    row('groups', 'send', ['Send to WhatsApp groups', 'Mandar a grupos de WhatsApp', 'Enviar a grupos de WhatsApp'], 'better', {
      competitorHas: false,
      detail: ['With numbers connected by QR, through the chat endpoint', 'Con números conectados por QR, por el endpoint del chat', 'Com números conectados por QR, pelo endpoint do chat'],
    }),

    // Webhooks
    row('inbound-webhook', 'receive', ['Incoming messages on your webhook', 'Los mensajes que entran, en tu webhook', 'As mensagens que chegam, no seu webhook'], 'have', { weight: 2 }),
    row('signed-webhooks', 'receive', ['Signed webhook requests', 'Pedidos de webhook firmados', 'Pedidos de webhook assinados'], 'have', {
      weight: 2,
      detail: ['HMAC-SHA256 with a secret per endpoint', 'HMAC-SHA256 con un secreto por endpoint', 'HMAC-SHA256 com um segredo por endpoint'],
    }),
    row('status-callbacks', 'receive', ['Delivery status on your webhook (delivered, read, failed)', 'Estado de entrega en tu webhook (entregado, leído, falló)', 'Status de entrega no seu webhook (entregue, lida, falhou)'], 'missing', {
      weight: 2,
      detail: ['The status shows in the message log only', 'El estado se ve solo en el registro de mensajes', 'O status aparece só no registro de mensagens'],
    }),
    row('webhook-retries', 'receive', ['Retries when your server fails', 'Reintentos cuando tu servidor falla', 'Novas tentativas quando seu servidor falha'], 'have', {
      detail: ['Five retries: after 1 and 5 minutes, 30 minutes, 2 hours and 12 hours', 'Cinco reintentos: al minuto, a los 5 y a los 30 minutos, a las 2 y a las 12 horas', 'Cinco novas tentativas: após 1, 5 e 30 minutos, 2 e 12 horas'],
    }),
    row('fallback-url', 'receive', ['Fallback URL when the main one fails', 'URL de respaldo cuando la principal falla', 'URL de reserva quando a principal falha'], 'missing'),
    row('reply-from-webhook', 'receive', ['Reply from the webhook response', 'Responder desde la respuesta del webhook', 'Responder pela resposta do webhook'], 'missing'),
    row('event-selection', 'receive', ['Pick the events each endpoint gets', 'Elegir los eventos que recibe cada endpoint', 'Escolher os eventos que cada endpoint recebe'], 'have'),
    row('per-number-webhook', 'receive', ['A different webhook per number', 'Un webhook distinto por número', 'Um webhook diferente por número'], 'missing', {
      detail: ['An endpoint gets the events of every number in the workspace', 'Un endpoint recibe los eventos de todos los números del workspace', 'Um endpoint recebe os eventos de todos os números do workspace'],
    }),

    // Consola
    row('api-keys', 'console', ['API keys: create, see once and revoke', 'API keys: crear, ver una sola vez y revocar', 'Chaves de API: criar, ver uma única vez e revogar'], 'have', { weight: 2 }),
    row('scoped-keys', 'console', ['Keys limited by permission', 'Keys limitadas por permiso', 'Chaves limitadas por permissão'], 'have', {
      detail: ['Read or write per app, and the key acts as the person who created it', 'Lectura o escritura por app, y la key actúa como la persona que la creó', 'Leitura ou escrita por app, e a chave age como a pessoa que a criou'],
    }),
    row('playground', 'console', ['Try a request from the browser', 'Probar un pedido desde el navegador', 'Testar um pedido pelo navegador'], 'have'),
    row('code-examples', 'console', ['Code examples to copy', 'Ejemplos de código para copiar', 'Exemplos de código para copiar'], 'partial', {
      detail: ['curl, Node.js and Python', 'curl, Node.js y Python', 'curl, Node.js e Python'],
    }),
    row('sdks', 'console', ['Official SDKs', 'SDKs oficiales', 'SDKs oficiais'], 'missing', { weight: 2 }),
    row('message-log', 'console', ['Message log with delivery status', 'Registro de mensajes con estado de entrega', 'Registro de mensagens com status de entrega'], 'partial', {
      weight: 2,
      detail: [
        'The last 50 messages of the last 7 days, by number and direction. No search or export',
        'Los últimos 50 mensajes de los últimos 7 días, por número y dirección. Sin búsqueda ni exportación',
        'As últimas 50 mensagens dos últimos 7 dias, por número e direção. Sem busca nem exportação',
      ],
    }),
    row('webhook-log', 'console', ['Log of webhook deliveries, with resend', 'Registro de entregas de webhooks, con reenvío', 'Registro de entregas de webhooks, com reenvio'], 'have', {
      detail: ['Status, attempts, response code and the body sent', 'Estado, intentos, código de respuesta y el cuerpo enviado', 'Status, tentativas, código de resposta e o corpo enviado'],
    }),
    row('error-alerts', 'console', ['Error codes and alerts', 'Códigos de error y alertas', 'Códigos de erro e alertas'], 'partial', {
      detail: ['Every error has a code and a message. There are no alerts', 'Cada error tiene un código y un mensaje. No hay alertas', 'Cada erro tem um código e uma mensagem. Não há alertas'],
    }),
    row('cli', 'console', ['Command line tool', 'Herramienta de línea de comandos', 'Ferramenta de linha de comando'], 'missing'),
    row('sandbox', 'console', ['Test sender, without a number of your own', 'Remitente de prueba, sin un número propio', 'Remetente de teste, sem um número próprio'], 'missing'),

    // Cuenta
    row('subaccounts', 'account', ['Subaccounts', 'Subcuentas', 'Subcontas'], 'missing'),
    row('usage', 'account', ['Usage reports and spending alerts', 'Reportes de uso y alertas de gasto', 'Relatórios de uso e alertas de gasto'], 'missing'),
    row('buy-numbers', 'account', ['Buy phone numbers', 'Comprar números de teléfono', 'Comprar números de telefone'], 'missing'),
    row('open-source', 'account', ['Open source and self-hostable', 'Open source y para tu propio servidor', 'Open source e para seu próprio servidor'], 'better', { competitorHas: false }),

    // Canales
    row('sms', 'channels', ['SMS and MMS', 'SMS y MMS', 'SMS e MMS'], 'missing', { weight: 2 }),
    row('voice', 'channels', ['Voice calls', 'Llamadas de voz', 'Chamadas de voz'], 'missing', { weight: 2 }),
    row('email', 'channels', ['Email', 'Email', 'Email'], 'missing'),
    row('verify', 'channels', ['Verification codes', 'Códigos de verificación', 'Códigos de verificação'], 'missing'),
  ],
};

export default parity;
