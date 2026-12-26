# Benchmark: Relay contra Twilio

Escrito el 2026-12-25. Base de `content/feature-parity/relay.ts`. Cada fila de paridad sale de una de estas capacidades.

Relay es la capa para desarrolladores de la suite: una API de mensajería con su consola. Empieza por WhatsApp y
se apoya en lo que ya tiene Lines (números, API v1 y webhooks), sin un segundo motor de mensajes.

## Fuentes

Leídas el 2026-12-25:

- WhatsApp en Twilio (cómo se manda, plantillas, callbacks de estado, mensajes que entran, remitentes y sandbox):
  https://www.twilio.com/docs/whatsapp/api
- Seguridad de los webhooks (header `X-Twilio-Signature`, HMAC-SHA1 con el auth token, o una clave compartida con
  HMAC-SHA256): https://www.twilio.com/docs/usage/webhooks/webhooks-security

El resto de la tabla (SMS, voz, email, códigos de verificación, SDKs, CLI, subcuentas, reportes de uso, compra de
números, grupos de remitentes, mensajes programados) sale del índice público de la documentación de Twilio
(https://www.twilio.com/docs) y no se volvió a leer página por página en este corte. Queda como pendiente abajo.

## Modelo de Twilio (lo que copiamos)

- **Un pedido para mandar**: `POST /Messages` con `From`, `To` y `Body` (y `MediaUrl` para archivos). La respuesta
  trae el mensaje con su `sid` y su `status`.
- **Plantillas**: fuera de la ventana de atención, WhatsApp solo deja mandar plantillas aprobadas, que se administran
  en la consola.
- **Callbacks de estado**: con `StatusCallback`, Twilio llama a tu URL cada vez que el mensaje cambia de estado.
- **Mensajes que entran**: un webhook por remitente, con una URL de respaldo si la principal falla, y se puede
  contestar desde la respuesta del webhook.
- **Firma**: cada pedido a tu servidor va firmado.
- **Consola**: API keys, registro de mensajes, registro de errores, sandbox de WhatsApp para probar sin número propio.

## Lo que hicimos en el primer corte (2026-12-25)

App nueva **Relay** (en vista previa interna: `coming_soon`, solo el staff la abre).

- **Inicio**: los números de Lines que la persona ve, con su id, y el ejemplo para mandar el primer mensaje en curl,
  Node.js o Python, armado con el id real del número y un marcador para la key.
- **Un pedido para mandar a un teléfono**: `POST /api/v1/groups/messages` con `from` (id del número), `to` (teléfono)
  y `body`. Abre el chat 1:1 o lo crea (`startChat`) y manda por `sendMessage`, el mismo camino de la app. Antes la
  API solo mandaba a un chat que ya existía.
- **API keys**: el panel de Ajustes › API, dentro de Relay (crear, ver una sola vez, revocar).
- **Playground**: número, destinatario y texto; corre el mismo `relaySend` que la API y muestra el pedido, la
  respuesta sin tocar y el curl equivalente.
- **Webhooks**: los del workspace con eventos `groups.*` (`lib/webhooks.ts`: firma HMAC-SHA256, cinco reintentos,
  registro). Crear, pausar, borrar, evento de prueba, registro de entregas con estado, intentos y código, y reintento.
- **Registro de mensajes**: los últimos 50 de los últimos 7 días, por número y dirección, con estado de entrega y de
  dónde salió cada uno (API, app, agente, Flow, envío masivo). Solo lee `groups_messages`.
- **Permisos**: guests no entran. Keys y webhooks, solo dueños y admins. Un member ve y usa los números que ve en
  Lines y los chats que puede abrir; con los teléfonos ocultos, los ve enmascarados. Sin Lines, no ve ninguno.
- **Base**: ninguna tabla nueva y ninguna escritura por pedido. Se escribe cuando alguien crea una key, guarda un
  webhook, manda una prueba o manda un mensaje (lo mismo que ya escribía Lines).

## Lo que falta, por prioridad

1. **Estado de entrega en el webhook** (`groups.message.status`: entregado, leído, falló). Hoy se ve solo en el
   registro. Es lo primero que pide quien viene de Twilio.
2. **Archivos en el pedido por teléfono** (`media` en `POST /api/v1/groups/messages`), hoy solo por el endpoint del chat.
3. **Un mensaje por id** (`GET /api/v1/groups/messages/:id`) para consultar su estado.
4. **Plantillas aprobadas** para números de la Cloud API de Meta.
5. **Webhook por número** (filtro de números en el endpoint).
6. **Registro con búsqueda, más de 7 días y exportación**, y un registro de pedidos a la API. El de pedidos necesita
   dónde guardarlos sin escribir en Turso por cada llamada (logs de la plataforma o un almacenamiento aparte).
7. **SDKs oficiales** (Node y Python primero) y una herramienta de línea de comandos.
8. **Remitente de prueba** para probar sin número propio.
9. **Reportes de uso** por key y por número.
10. Otros canales (SMS, voz, email, códigos de verificación): no están planeados en este corte.

Pendiente del benchmark: releer página por página lo que hoy sale del índice de la documentación (ver Fuentes) y
corregir las filas que cambien.
