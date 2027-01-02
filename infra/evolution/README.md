# Evolution API con parches de zerosoft

Las líneas de WhatsApp de Lines e Inbox corren sobre [Evolution API](https://github.com/evolution-foundation/evolution-api)
(Railway, proyecto `zerosoft-groups-whatsapp`, servicio `evolution`). Esta carpeta arma una imagen de Evolution con
los parches de `patches/` aplicados sobre su código fuente, para lo que la versión oficial todavía no resuelve.

Desde el 29/12 la base es la estable **2.4.0** (Baileys 7.2.0). Antes de pasar a producción, leer
[Pasar a 2.4.0](#pasar-a-240-paso-del-dueño): pide activar una licencia y tiene migraciones de base.

| Archivo | Qué es |
|---|---|
| `VERSION` | La versión de Evolution (etiqueta del repo oficial) sobre la que se aplican los parches. |
| `PATCH_LEVEL` | Sube cuando cambian los parches sin cambiar la versión. |
| `patches/*.patch` | Diffs contra el código fuente, en orden. |

La imagen sale como `ghcr.io/lschiaffino/zerosoft-evolution:<VERSION>-zs<PATCH_LEVEL>` (y `:latest`), desde
`.github/workflows/evolution-image.yml`. Antes de armarla, el workflow corre los tests unitarios y de contrato de
Evolution (`tsc --noEmit` y `vitest`, sin base) sobre el código con los parches; si fallan, no se publica nada.

## Parches

- `0001-chats-update-forward-state.patch` (retirado el 29/12): el webhook `CHATS_UPDATE` solo mandaba el id del chat;
  el parche sumaba `archived`, `pinned` y `unreadCount`. Lo propusimos a Evolution
  ([#2791](https://github.com/evolution-foundation/evolution-api/pull/2791)) y está en 2.4.0 (un chat desfijado
  llega ahora con `pinned: 0`).
- `0002-recover-dropped-messages.patch`: los mensajes que llegan y no se pueden descifrar (`No session record`,
  `Invalid PreKey ID`, `Message absent from node`, etc.) Evolution los tiraba con un "Message ignored" en el log, y
  nunca llegaban ni a su base ni a zerosoft (pasó con mensajes mandados desde el teléfono). Ahora:
  - le pide una vez al teléfono que reenvíe ese mensaje (`requestPlaceholderResend` de Baileys; el reenvío llega como
    un `MESSAGES_UPSERT` normal con el mismo id);
  - avisa por el webhook con un `MESSAGES_UPSERT` sin `message`, con `zsUndecryptable: true`, `key`,
    `messageTimestamp` y `messageStubParameters` (el motivo). zerosoft lo lee como "falta un mensaje en este chat"
    (`parseEvolutionWebhook` → `{ type: 'missing' }`); quien no lo conoce lo ignora porque no trae contenido;
  - suma `POST /chat/fetchHistory/{instance}` con `{ remoteJid, count?: 1..100, after?: segundos }` (mismo `apikey`
    que el resto de `/chat`): pide al teléfono el historial de ese chat (`fetchMessageHistory`), anclado en el mensaje
    guardado más viejo posterior a `after`, o en el más nuevo. Responde `{ requestId, anchor, count }`. Lo que manda
    el teléfono llega por `MESSAGES_SET` (con `syncType: 'ON_DEMAND'`), se guarda en la base de Evolution y zerosoft
    lo guarda como historial (sin avisos ni automatizaciones);
  - en ese historial pedido, lo repetido se busca en la base y no en el caché de la primera sincronización (que no
    tiene lo que llegó después).

  WhatsApp solo manda los mensajes anteriores al ancla: si el que falta es el último del chat, lo recupera el reenvío
  del teléfono, no el historial. Las dos cosas necesitan el teléfono conectado a internet.

- `0003-sync-chat-state-on-connect.patch`: suma `POST /chat/syncChatState/{instance}` (sin cuerpo, mismo `apikey`),
  que relee desde cero la colección donde viven archivado y fijado (`regular_low`) y manda cada chat por
  `CHATS_UPDATE`. **Solo a mano y con cuidado:** borra el estado guardado de la línea, y si rearmarlo falla (falta una
  clave, `Invalid patch mac`) la línea deja de recibir los cambios del teléfono hasta volver a vincularla. La primera
  versión lo corría sola en cada conexión y el 14/11 rompió así el archivado desde el teléfono; ya no lo hace.

- `0004-group-metadata-pace-app-state-guard.patch`:
  - **Metadata de grupos sin 429.** Al conectar, Baileys trae todos los grupos de una y Evolution los volvía a pedir
    uno por uno (`groupMetadata`), con decenas de `rate-overlimit` por línea en cada reinicio. Guardar en la caché la
    metadata que ya vino lo hace Evolution desde 2.4.0 (lo propusimos en
    [#2797](https://github.com/evolution-foundation/evolution-api/pull/2797)); el parche deja lo nuestro: cada grupo
    tiene un solo pedido en vuelo; un cambio de participantes hace un pedido (antes dos), y si la línea salió del
    grupo lo saca de la caché sin pedir nada (lo de 2.4.0); `/group/participants` responde desde la caché (1 h,
    renovada con cada evento del grupo); y después de un `rate-overlimit` no se le pide metadata a WhatsApp por un
    minuto.
  - **Archivar no miente.** `/chat/archiveChat` y `/chat/markChatUnread` responden `409` con
    `app_state_unavailable: missing_key | sync_failed | not_connected` (en `response.message`) cuando la línea no
    tiene su clave de app-state o no puede sincronizar `regular_low`. Antes Baileys armaba el cambio sobre un estado
    vacío, WhatsApp no lo aplicaba y Evolution respondía "archivado". zerosoft lo muestra como "volvé a vincular la
    línea". Una cuenta cuyo `regular_low` nunca tuvo cambios también da `sync_failed` (caso raro).

- `0005-baileys-skip-patch-mac.patch` (retirado el 29/12): Baileys 7.0.0-rc.9 validaba siempre el MAC de cada patch
  de app-state y, si uno no daba (`Invalid patch mac`), borraba el estado de `regular_low`. Baileys 7.2.0 (el de
  Evolution 2.4.0) usa `appStateMacVerification` (false por defecto, como WhatsApp Web), lee el app-state en
  `baileys-core` y, si una página falla, deja el estado como estaba en vez de borrarlo.

- `0006-fetch-history-given-anchor.patch`: `POST /chat/fetchHistory/{instance}` acepta `anchor: { id, fromMe?, timestamp,
  participant? }` (segundos): el mensaje exacto desde el que se piden los anteriores, aunque Evolution no lo tenga
  guardado. Sin esto el ancla se busca en la base de Evolution (el primer mensaje posterior a `after`), y después de
  volver a vincular una línea la instancia es nueva y no tiene los mensajes viejos: el ancla caía en uno más nuevo y
  WhatsApp volvía a mandar lo que zerosoft ya tenía. Lo usa "Cargar mensajes anteriores" de Inbox y Lines. La
  respuesta lleva `given: true` y el `anchor` que se usó. Un Evolution sin este parche ignora el campo.

- `0007-archive-last-message-filter.patch`: `/chat/archiveChat` y `/chat/markChatUnread` sin `lastMessage` buscan el
  último mensaje del chat con `{ key: { remoteJid } }`, un filtro que Prisma no acepta sobre la columna JSON `key`:
  respondían 500 siempre (en producción, cada archivado de zerosoft era un 500 y después un 201 con la referencia
  nuestra). Evolution 2.4.0 ya filtra por path (`key.remoteJid`); el parche suma probar con `key.remoteJidAlt` (el
  otro id del chat, teléfono ↔ lid) cuando no hay ninguno.

- `0008-group-updates-reach-webhook.patch`: los cambios de un grupo hechos en el teléfono (o por otra persona)
  llegan al webhook:
  - **Asunto y descripción.** Baileys los emite como `groups.update` (con `author`), pero el filtro del webhook de
    la instancia comparaba el evento `GROUPS_UPDATE` contra la opción `GROUP_UPDATE` (la única que acepta la
    validación) y nunca coincidía. Ahora `GROUP_UPDATE` en los eventos de la instancia recibe `groups.update`.
    Evolution 2.4.0 guarda `GROUP_UPDATE` como `GROUPS_UPDATE` al registrar un webhook nuevo, pero no cambia los ya
    guardados (los de todas nuestras líneas): por eso sigue.
  - **Solo cambios.** Al conectar, Baileys emite la metadata completa de todos los grupos por `groups.update`:
    eso ya no sale por el webhook (eran megas por línea); se sigue guardando en la caché como en 0004.
  - **Foto del grupo.** Llegaba solo como mensaje de sistema sin contenido (GROUP_CHANGE_ICON), que Evolution
    descartaba. Ahora sale como `GROUPS_UPDATE` con `{ id, picture: 'changed' | 'removed', author, authorPn }`.

  zerosoft lo lee en `parseEvolutionWebhook` (`groups.update` → `{ type: 'group' }`, lib/wa-group-events.ts).

- `0009-sticker-animated.patch` (retirado el 29/12): los stickers animados en base64 salían quietos (sharp sin
  `animated` y el `StickerMessage` sin `isAnimated`). Lo propusimos a Evolution
  ([#2798](https://github.com/evolution-foundation/evolution-api/pull/2798)) y está en 2.4.0. zerosoft sigue mandando
  los WebP de la colección con `notConvertSticker: true` (`evolutionStickerBody` en lib/groups-media.ts).

- **La causa de fondo del archivado roto (18/11), arreglada en 0010.** Evolution guarda cada clave de app-state en
  disco con `JSON.stringify`, que usa el `toJSON` del mensaje protobuf y deja los bytes de la clave como texto
  base64. Al leerla usa `AppStateSyncKeyData.create`, que no los convierte: la clave vuelve como texto, todas las
  claves derivadas salen mal, y la línea no puede leer ni firmar ningún cambio de archivado. Una línea recién
  vinculada andaba unos minutos (la clave seguía en la caché en memoria de Baileys, 5 minutos) y después dejaba de
  archivar en las dos direcciones. Ahora, al leer una clave guardada como texto, se convierte a bytes.

- `0010-ask-phone-for-app-state-keys.patch`: una línea sin su clave de app-state ya no queda sin archivar para
  siempre. Las claves viven en disco, y las líneas vinculadas antes de que hubiera volumen las perdieron en un
  deploy: el teléfono solo las manda al vincular, o si se las piden. Ahora:
  - antes de archivar o marcar no leído, si falta la clave de la línea se le pide al teléfono
    (`APP_STATE_SYNC_KEY_REQUEST`, el mensaje entre dispositivos propios que usa WhatsApp Web) y se espera hasta 12 s;
    Baileys la guarda sola al recibir la respuesta. Lo mismo si `regular_low` no se puede leer porque tiene cambios
    cifrados con claves anteriores que faltan: se piden esas y se relee una vez. Cada clave se pide como mucho una
    vez cada 10 minutos;
  - si el teléfono no las manda, sigue el `409` (`missing_key`, `sync_failed`, o `sync_failed_missing_keys` cuando
    lo que impide leer la colección son claves que faltan) y hay que volver a vincular;
  - cuando Baileys no puede leer una página de una colección de app-state, el motivo sale en el log como error
    (Baileys 7.2.0 lo anota como warn, que con `LOG_BAILEYS=error` no se guarda; `sed` sobre `chats.js`, el build
    falla si la línea cambió);
  - `POST /chat/appState/{instance}` (sin cuerpo, mismo `apikey`) responde el diagnóstico sin tocar nada ni mostrar
    claves: `{ connection, hasKeyId, hasKey, missingKeys, keysAsked, versions: { regular_low, ... } }`.

  Retirado el 29/12, con Baileys 7.2.0 (lee el app-state en `baileys-core`, compilado, donde ya no se puede hacer
  `sed`): saltear un `REMOVE` sin entrada previa (`tried remove, but no previous op`) y saltear un registro que no
  se puede descifrar o decodificar. Baileys 7.2.0 hace las dos cosas solo, y si igual falla una página deja el
  estado como estaba (antes lo borraba). Con eso también se fueron los contadores `records` y `lastServerAnswer` de
  `/chat/appState` (ahora vienen vacíos).

- `0011-group-receipts-reach-webhook.patch` (retirado el 19/11): mandaba al webhook los tildes de "entregado" y
  "leído" de los mensajes propios en grupos. Salió en `zs18` el 18/11 y a la hora y media la línea de Inbox empezó a
  mandar tandas de 150 a 200 avisos juntos que saturaron la base de zerosoft; se volvió a `zs17`. No quedó probado
  que fuera la causa, pero era el único cambio. Para reponerlo hace falta un tope de avisos por minuto. El parche
  está en el historial de git.
- `0012-skip-mutations-without-key.patch` (retirado el 29/12): un cambio de app-state cifrado con una clave que la
  línea no tiene tiraba la colección (el 19/11 en la línea de Inbox: "failed to find key", `regular_low` sin versión
  y sin archivado en ninguna dirección); el parche lo salteaba. Baileys 7.2.0 lo resuelve distinto y en
  `baileys-core`, donde no se puede hacer `sed`: la colección queda "bloqueada" con el estado que tenía (no se
  borra), se vuelve a leer sola cuando llega la clave, y 0010 se la pide al teléfono. **A mirar:** si el teléfono
  nunca manda esa clave, la línea no recibe los archivados hechos en el teléfono después de ese cambio (antes del
  parche pasaba lo mismo, y además se perdía todo); volver a vincularla lo arregla.
- `0013-forward-flag.patch`: los reenvíos de zerosoft salen marcados como reenvíos. WhatsApp muestra "Reenviado" con
  `contextInfo.isForwarded` y "Reenviado muchas veces" con `contextInfo.forwardingScore` >= 5; Evolution no dejaba
  pasar ninguno de los dos y el reenvío llegaba como un mensaje nuevo.
  - `/message/sendText`, `/message/sendMedia`, `/message/sendWhatsAppAudio` y `/message/sendSticker` aceptan
    `forward: { score?: number, key?: { id, remoteJid, fromMe } }`. Sin `forward` no cambia nada.
  - Con `key`, si ese mensaje está guardado en la base de esta instancia y es lo mismo que se pide mandar (mismo tipo,
    mismo texto o pie, nota de voz o no), sale con el reenvío de Baileys (`sendMessage(jid, { forward, force: true })`,
    `generateForwardMessageContent`): el mismo contenido y, en un archivo, el que ya está en el servidor de WhatsApp,
    sin volver a subirlo. Un archivo solo si tiene su clave (32 bytes) y su ruta y es de los últimos 7 días (después
    WhatsApp puede haberlo borrado y quien lo recibe no lo podría bajar). El score es el mayor entre el pedido y el
    del original + 1.
  - Si no, el mensaje se arma como siempre (texto, o el archivo que manda zerosoft) y lleva `isForwarded: true` y
    `forwardingScore` en el `contextInfo` (en grupos y en chats de a dos).

  zerosoft lo manda solo al reenviar (`evolutionForward` en lib/wa-forward.ts; Lines e Inbox). Un Evolution sin este
  parche ignora el campo (la validación de Evolution no rechaza campos de más) y el reenvío sale como antes, sin la
  marca.

- `0014-group-receipts-on-demand.patch`: "Leído por" y "Entregado a" de los mensajes propios en grupos, **sin
  webhooks** (lo que no pudo 0011). Baileys emite `message-receipt.update` por persona (`{ key, receipt: { userJid,
  receiptTimestamp | readTimestamp } }`); Evolution 2.3.7 solo lo usaba para marcar leídos los mensajes *recibidos*
  de ese chat (`updateMessagesReadedByTimestamp`) y no lo guardaba ni lo mandaba (`MessageUpdate` guarda el
  `status` de `messages.update`, que en un grupo nunca trae a la persona ni la hora). Ahora:
  - cada confirmación de un mensaje propio en un grupo (no la de la propia cuenta) entra a una cola en memoria que
    junta las repetidas (misma persona y mensaje: una fila con la hora más temprana), con tope de 20.000 filas;
  - cada 2 s la cola se escribe en la tabla `ZsMessageReceipt` (clave instancia + mensaje + persona; se crea sola
    con `CREATE TABLE IF NOT EXISTS`, sin migración de Prisma) con un `INSERT ... ON CONFLICT` de hasta 500 filas
    por sentencia. Lo de más de 30 días se borra una vez por hora;
  - `POST /chat/messageReceipts/{instance}` con `{ id, remoteJid? }` (mismo `apikey`) responde
    `{ id, receipts: [{ userJid, phone?, deliveredAt, readAt, playedAt }] }` (segundos Unix; `phone` es el
    teléfono de un lid si Baileys lo sabe). zerosoft lo pide solo cuando alguien abre la Info del mensaje
    (lib/wa-receipts-store.ts: como mucho un pedido cada 15 s por mensaje, y nada por 10 min en una línea que da 404);
  - en el `Dockerfile`, un `sed` hace que Baileys guarde "escuchado" (audio) en un grupo como `playedTimestamp` en
    vez de `readTimestamp` (el build falla si la línea cambió; Baileys 7.2.0 ya lo separa en los chats de a dos);
  - Evolution 2.4.0 manda cada confirmación de un grupo al webhook como un `MESSAGES_UPDATE` por persona y por mensaje
    ([#2763](https://github.com/evolution-foundation/evolution-api/pull/2763)): lo mismo que hacía 0011 y saturó la
    base de zerosoft el 18/11, y zerosoft lo tomaría como el estado del mensaje entero. El parche lo apaga salvo
    `ZS_GROUP_RECEIPT_WEBHOOKS=true` (y ajusta el test de contrato de Evolution que lo prueba).

  **Apagado por defecto:** solo con `ZS_MESSAGE_RECEIPTS=true` en el servicio y con Postgres. Apagado, no se guarda
  nada y el endpoint responde 404, como un Evolution sin el parche: zerosoft muestra lo que tiene (las horas de los
  1:1 llegan por el webhook de siempre) y una nota en los grupos. Carga: cero webhooks nuevos; en el gateway, una
  escritura por tanda de 2 s (en vez de una por confirmación); en zerosoft, un pedido por apertura de la Info.
  Para ver cómo va: `globalThis.__zsReceipts` (encoladas, descartadas, escritas, fallidas).

- `0015-send-event.patch`: mandar eventos de WhatsApp (el "Evento" del menú de adjuntar del teléfono). Evolution 2.3.7
  no tenía endpoint; Baileys 7.0.0-rc.9 ya arma el `eventMessage` (`sendMessage(jid, { event })`, con su
  `messageSecret`). Ahora:
  - `POST /message/sendEvent/{instance}` (mismo `apikey`) con `{ number, name, description?, startTime, endTime?,
    location?: { name }, extraGuestsAllowed?, quoted?, mentioned?, delay? }` (`startTime` y `endTime` en segundos
    Unix; el fin, después del inicio). Responde como `/message/sendPoll`: el mensaje mandado con su `key`;
  - el evento no pasa por el reenvío que Evolution usa para lo que no es texto (igual que las encuestas), sale con el
    `event` de Baileys.

  Sin link de llamada (Baileys lo pide con `getCallLink`, que Evolution no le pasa) y sin respuestas de quién va
  (llegan cifradas con el secreto del evento). zerosoft lo usa desde el menú de adjuntar de Lines e Inbox
  (`sendEvent` en lib/groups-provider-bridge.ts); un Evolution sin este parche responde 404 y la app avisa que hace
  falta el servidor actualizado.

- `0016-pin-message.patch`: fijar y desfijar mensajes en el chat de WhatsApp, como el teléfono. Evolution 2.3.7 no
  tenía endpoint; Baileys 7.0.0-rc.9 ya arma el `pinInChatMessage` (`sendMessage(jid, { pin: key, type, time })`).
  Ahora:
  - `POST /message/sendPin/{instance}` (mismo `apikey`) con `{ number, key: { id, fromMe?, participant? }, pin,
    duration? }`. `pin: true` fija por `duration` segundos (86400, 604800 o 2592000, las opciones del teléfono; 7
    días si no dice) y `false` desfija. Responde el mensaje del pin;
  - WhatsApp necesita la key completa del mensaje fijado (en un grupo, quién lo mandó): se busca por id en la tabla
    `Message` de la instancia, y si no está (llegó antes de volver a vincular la línea) se usa `fromMe` y
    `participant` del pedido. Un mensaje de otra persona en un grupo sin `participant` responde 400.

  Los pins que llegan (del teléfono o de otra persona del chat) ya salían por `MESSAGES_UPSERT` como un mensaje con
  `pinInChatMessage`; zerosoft los lee en `parseEvolutionWebhook` (`{ type: 'pin' }`). zerosoft fija desde el menú del
  mensaje de Lines e Inbox (`pinMessage` en lib/groups-provider-bridge.ts, 30 días como en WAHA); un Evolution sin
  este parche responde 404 y el mensaje queda fijado solo en zerosoft, como antes.

- `0017-poll-vote.patch`: votar en una encuesta desde zerosoft, como el teléfono. Evolution 2.3.7 no tenía endpoint y
  Baileys 7.0.0-rc.9 solo sabe descifrar votos, no armarlos. Ahora:
  - `POST /message/sendPollVote/{instance}` (mismo `apikey`) con `{ number, pollMessageId, options }`: `options` son
    los nombres de las opciones elegidas (vacío saca el voto; hasta 12). Responde la key del voto;
  - busca la encuesta en la tabla `Message` (su `messageSecret` y sus opciones; 404 si no está o no tiene secreto,
    400 si una opción no existe o hay más que las que deja elegir), cifra el `PollVoteMessage` como WhatsApp Web
    (HKDF-SHA256 del secreto con `pollId + creador + votante + "Poll Vote"`, AES-256-GCM con IV de 12 bytes y AAD
    `pollId\0votante`, opciones como SHA-256 de su nombre) y lo manda con `relayMessage` como `pollUpdateMessage`
    (`type="poll"` en la stanza). Creador y votante van como LID si el chat usa LID y se conocen los dos, si no como
    número; los teléfonos prueban los dos pares al descifrar.

  Probado con una vuelta completa contra `decryptPollVote` de Baileys rc.9; falta probarlo con un teléfono real.
  WhatsApp no devuelve el voto propio como eco, así que zerosoft lo da por confirmado cuando el endpoint responde
  bien (`sendPollVote` en lib/groups-provider-bridge.ts). Un Evolution sin este parche responde 404 y la app vuelve a
  mostrar la nota de votar desde el teléfono.

  Evolution 2.4.0 trae su propio `/message/sendPollVote` con otra forma (`{ key, options, jidMode? }`,
  [#2777](https://github.com/evolution-foundation/evolution-api/pull/2777)). Desde 2.4.0 el parche no suma otra
  ruta: la misma acepta las dos formas (con `pollMessageId` va por la nuestra, si no por la de Evolution). Y el voto
  sale con `<meta polltype="vote" content_type="add_on"/>`, como el de Evolution: según ellos, sin `content_type` el
  servidor confirma pero no entrega el voto. Pasar zerosoft a la forma de Evolution queda para otro PR.

- `0018-gif-playback.patch` (retirado el 29/12): `/message/sendMedia` con `mediatype: 'video'` y `gifPlayback: true`
  (también `'true'` en multipart) manda el video como GIF. Está en Evolution 2.4.0
  ([#2540](https://github.com/evolution-foundation/evolution-api/pull/2540)), con la misma forma; zerosoft lo sigue
  mandando igual (`sendMedia` en lib/groups-provider-bridge.ts).

- `0019-event-response.patch`: quién va a un evento (Voy, Quizás, No voy). Cada respuesta llega como
  `encEventResponseMessage`, cifrada con el `messageSecret` del evento (como un voto de encuesta, con
  `"Event Response"`). Baileys rc.9 la descifra solo si `getMessage` le da el secreto como bytes, y Evolution lo
  guarda como texto; además el resultado salía por `messages.update` y Evolution no lo mandaba al webhook. Ahora, en
  `messages.upsert`, se busca el evento en la tabla `Message`, se prueban los pares creador/quien responde (LID y
  teléfono, como en los votos) con `decryptEventResponse` de Baileys y el resultado va en el mismo `MESSAGES_UPSERT`:
  `message.encEventResponseMessage.zsResponse = { response: 'GOING' | 'NOT_GOING' | 'MAYBE', timestampMs,
  extraGuestCount }`. Si no se puede descifrar (el evento llegó antes de vincular la línea, falta el secreto), sale
  como antes y queda un aviso en el log. zerosoft lo lee en `parseEvolutionWebhook` (`{ type: 'event_response' }`,
  lib/wa-event-rsvps.ts) y lo muestra en la tarjeta del evento en Lines e Inbox; un Evolution sin este parche manda la
  respuesta cifrada y zerosoft la ignora, como antes.

- `0020-event-response-send.patch`: responder a un evento desde zerosoft (Voy, Quizás, No voy), como el teléfono, y
  quién va también en el historial. Evolution 2.3.7 no tenía endpoint y Baileys 7.0.0-rc.9 solo sabe descifrar
  respuestas, no armarlas. Ahora:
  - `POST /message/sendEventResponse/{instance}` (mismo `apikey`) con `{ number, eventMessageId, response }`
    (`response`: `GOING`, `NOT_GOING` o `MAYBE`). Responde `{ key, eventMessageId, response }`;
  - busca el evento en la tabla `Message` (400 `event_not_found` si no está, por ejemplo si llegó antes de vincular la
    línea; `event_secret_missing` sin su `messageSecret`; `event_canceled` si se canceló), cifra el
    `EventResponseMessage { response, timestampMs, extraGuestCount: 0 }` como el voto de 0017 pero con
    `"Event Response"` (HKDF-SHA256 del secreto con `eventId + creador + quien responde + "Event Response"`,
    AES-256-GCM con IV de 12 bytes y AAD `eventId\0quien responde`) y lo manda con `relayMessage` como
    `encEventResponseMessage` (stanza `type="text"`, como WhatsApp Web y whatsmeow). Creador y quien responde van como
    LID si el chat usa LID y se conocen los dos, si no como número;
  - en `messaging-history.set` (el historial al vincular y el que se pide con `/chat/fetchHistory`), las respuestas a
    eventos se descifran como en vivo (0019) antes de salir por `MESSAGES_SET`: el evento se busca primero en la misma
    tanda (todavía no está guardado) y después en la tabla. Antes llegaban cifradas y zerosoft no sabía quién iba.

  Probado con una vuelta completa contra `decryptEventResponse` de Baileys rc.9 (los tres tipos, y que el par
  equivocado no descifra); falta probarlo con un teléfono real. WhatsApp no devuelve la respuesta propia como eco, así
  que zerosoft la da por confirmada cuando el endpoint responde bien (`sendEventResponse` en
  lib/groups-provider-bridge.ts, Lines e Inbox). Un Evolution sin este parche responde 404 y la app deja los botones
  deshabilitados con la nota de responder desde el teléfono.

  Como en 0017, Evolution 2.4.0 trae su propio `/message/sendEventResponse` (`{ key, response: 'going' | 'maybe' |
  'not_going' }`, [#2907](https://github.com/evolution-foundation/evolution-api/pull/2907)); la ruta acepta las dos
  formas (con `eventMessageId` va por la nuestra). Desde 2.4.0 la stanza sale como la de Evolution y el teléfono
  (`type="event"` y `<meta event_type="response"/>`) en vez de `type="text"`.

- `0021-event-edit.patch`: un evento cambiado o cancelado después de mandarlo (nombre, descripción, cuándo, dónde,
  cancelado). WhatsApp manda un `secretEncryptedMessage { targetMessageKey, encPayload, encIv, secretEncType:
  EVENT_EDIT }` cifrado con el `messageSecret` del evento, que Baileys 7.0.0-rc.9 no lee: el cambio se veía solo en el
  teléfono. Ahora, en `messages.upsert` y en `messaging-history.set` (con el evento de la misma tanda si vino), se
  busca el evento, se prueban los pares creador/quien lo cambió (LID y teléfono) y se descifra como whatsmeow
  (`msgsecret.go`): HKDF-SHA256 del secreto con sal de 32 ceros e info `eventId + creador + quien lo cambió +
  "Event Edit"`, AES-256-GCM sin AAD. El texto plano es un `Message` con el `eventMessage` nuevo entero, que sale en el
  mismo webhook como `message.secretEncryptedMessage.zsEventEdit = { eventMessage }` (int64 como número). zerosoft lo
  lee en `parseEvolutionWebhook` (`{ type: 'event_edit' }`, lib/wa-event-edit.ts) y actualiza la tarjeta en Lines e
  Inbox (tachada si se canceló, sin los botones de responder). Si no se puede descifrar sale como antes, con un aviso
  en el log; un Evolution sin este parche lo manda cifrado y zerosoft lo ignora. No toca la fila del evento en la
  base de Evolution. Falta probarlo con un teléfono real.

- `0022-event-edit-send.patch`: cambiar o cancelar desde zerosoft un evento que mandó la línea, como el teléfono.
  `POST /message/sendEventEdit/{instance}` con `{ number, eventMessageId, name, description?, startTime, endTime?,
  location? }` (el evento nuevo entero, segundos Unix) o `{ number, eventMessageId, isCanceled: true }`. Arma lo que
  lee 0021 al revés: un `Message { eventMessage }` con el evento nuevo (lo que no se edita, como la dirección y el
  punto del mapa de un lugar que no cambió, el link de la llamada o los invitados extra, sale del evento guardado),
  cifrado con el `messageSecret` del evento (HKDF-SHA256, sal de 32 ceros, info `eventId + yo + yo + "Event Edit"`,
  AES-256-GCM sin AAD; el LID propio en grupos y chats por LID, el teléfono en los demás, como 0020) y mandado como
  `secretEncryptedMessage { secretEncType: EVENT_EDIT }` con la stanza de whatsmeow (`type="event"`, `edit="1"`,
  `<meta event_type="edit"/>`). Después guarda el evento nuevo en la fila del mensaje, así la próxima respuesta o el
  próximo cambio parten de ahí. Solo eventos con `fromMe` y que no estén cancelados (400 si no; 400 también si el
  evento no está guardado o no tiene secreto). No vuelve eco por el webhook: zerosoft actualiza la tarjeta cuando el
  endpoint responde bien (`editEvent` en lib/groups-provider-bridge.ts). Un Evolution sin el parche responde 404 y la
  app avisa que hay que cambiarlo desde el teléfono. Falta probarlo con un teléfono real.

- `0023-ack-status-stanza.patch` (retirado el 29/12): confirmaba (ack) los nodos `<status>` sueltos (los estados de
  los contactos) que Baileys 7.0.0-rc.9 no conocía: sin el ack WhatsApp retenía todo detrás y cortaba el stream cada
  50 minutos (webhooks en tandas en la línea de Inbox del dueño desde el 7/12, [Baileys
  #2858](https://github.com/WhiskeySockets/Baileys/issues/2858)). Baileys 7.2.0 los confirma solo, en vivo y en la
  tanda offline (`CB:status` y `status` en el procesador offline), y Evolution 2.3.8 ya sumaba su propio ack. Del
  lado de la app, lib/wa-delivery-delay.ts sigue detectando una línea que recibe en tandas.

- `0024-change-number-stub-params.patch` (sobre el `Dockerfile`, porque Baileys vive en `node_modules`; antes
  `0024-offline-queue-survives-bad-node.patch`): un "cambió de número" en un grupo (notificación `modify`) llega con
  los JID crudos en `messageStubParameters`, y Baileys los lee con `JSON.parse` (`Unexpected non-whitespace character
  after JSON at position 15`, en `process-message.js`). En rc.9 ese error trababa para siempre la cola de la tanda
  offline (pasó el 16/12 con `zs31`: tandas cada 50 minutos, `<ack class="notification" type="encrypt">`). Baileys
  7.2.0 ya no traba la cola (cada nodo offline tiene su `catch`), así que esa parte se retiró; el `JSON.parse` sigue
  igual en 7.2.0 y el parche se queda con eso: los parámetros que no son JSON se leen como el JID que son
  (`{ id, phoneNumber }`). El build falla si cambian las líneas de referencia.

- `0025-system-messages.patch`: los mensajes de sistema de WhatsApp llegan a zerosoft. Baileys los entrega sin
  `message`, con `messageStubType` y `messageStubParameters`, y Evolution los descartaba en vivo y en el historial:
  "Tu código de seguridad cambió", las llamadas perdidas del historial, el aviso de cifrado, el link de invitación
  restablecido, la aprobación de admins para unirse, quién puede agregar participantes, "cambió de número", fijar o
  guardar un mensaje, los avisos de cuentas de empresa. Ahora:
  - en vivo salen como `MESSAGES_UPSERT` con `{ key, participant, pushName, messageTimestamp, messageStubType: <nombre
    del enum>, messageStubParameters: [texto], zsSystem: true }`. Los cambios de grupo que ya llegan como eventos del
    grupo (participantes, asunto, descripción, foto, ajustes, mensajes temporales) no se repiten;
  - en el historial (`messaging-history.set`) van en el mismo `MESSAGES_SET`, con la misma forma, y no se guardan en
    la base de Evolution (no tienen contenido);
  - los mensajes temporales de un chat 1:1 llegan como protocolMessage `EPHEMERAL_SETTING`, que Evolution tomaba por
    una edición (`MESSAGES_EDITED`, sin el chat): también salen como un stub `CHANGE_EPHEMERAL_SETTING` del chat con
    los segundos en el primer parámetro.

  zerosoft los lee en `parseEvolutionWebhook` (`{ type: 'notice' }`, lib/wa-system-notices.ts) y los muestra en Inbox
  y Lines como avisos centrados (lib/wa-group-events.ts). Los parámetros se leen con cuidado (un JID crudo donde se
  esperaba JSON no rompe nada, ver 0024). Quien no conoce `zsSystem` los ignora porque no traen contenido.

- `0026-baileys-7-2-4-scheduled-messages.patch`: sube Baileys de 7.2.0 a 7.2.4 (solo `package.json` y
  `package-lock.json`), para los mensajes programados de WhatsApp. WhatsApp manda un mensaje programado antes, cifrado
  (`conditionalRevealMessage`), y la clave a la hora programada. 7.2.0 ignoraba la clave: Evolution lo mandaba como
  `messageType: 'unknown'` sin contenido y el mensaje nunca aparecía en zerosoft. 7.2.4 guarda la copia cifrada y,
  cuando llega la clave, vuelve a mandar el mensaje por `MESSAGES_UPSERT` con el mismo id, el contenido real y la
  hora programada en `messageTimestamp`. Los que se programan desde el teléfono propio salen cuando WhatsApp los
  publica. zerosoft descarta la copia cifrada (`baileysContent`) para que la buena no choque con un id repetido.
  Las copias que esperan su clave viven en memoria (`scheduledMessageCache`, 30 días): si el contenedor se reinicia
  antes de la hora programada, ese mensaje no se descifra. Entre 7.2.0 y 7.2.4 no cambió la API pública y la sesión
  guardada sigue sirviendo sin volver a vincular; Baileys dejó de depender de `music-metadata` (lee la duración del
  audio solo) y ya no manda `buttonsMessage` (zerosoft no lo usa). Llega a las líneas con la imagen 2.4.0
  (`2.4.0-zs2`): producción sigue en `2.3.7-zs33`, con Baileys 7.0.0-rc.9, que tampoco los lee.
- `0027-archive-without-reference.patch`: `/chat/archiveChat` acepta `lastActivity` (segundos, la última actividad
  del chat según zerosoft). Sin mensaje de referencia (un chat vacío, o un grupo con solo mensajes ajenos sin
  `participant`) Evolution respondía 500 "Last message not found" y el chat no se archivaba nunca en el teléfono.
  Ahora, si su base no tiene un mensaje y llega `lastActivity`, manda el cambio con un `messageRange` sin mensajes
  (`{ lastMessageTimestamp }`, que Baileys acepta tal cual, como WhatsApp Web con un chat vacío). Si Baileys rechaza
  con 400 el mensaje guardado (clave incompleta, mensaje ajeno de grupo sin `participant`), reintenta igual con la
  hora de ese mensaje. La respuesta lleva `zsRange: 'activity' | 'timestamp'` cuando usó el rango sin mensajes. Un
  Evolution sin el parche ignora el campo (zerosoft lo toma como `no_reference`). Llega con `2.4.0-zs3`.
- `0028-license-no-global-key.patch`: en 2.4.0, si no hay licencia guardada y `AUTHENTICATION_API_KEY` está puesta,
  Evolution la prueba como licencia contra `license.evolutionfoundation.com.br`: manda **nuestra clave maestra** (la
  que maneja todas las instancias) en el header `X-Api-Key` a un servidor de terceros. El parche saltea ese paso salvo
  `ZS_LICENSE_TRY_GLOBAL_API_KEY=true`: se activa solo con `EVOLUTION_OPERATOR_EMAIL` o desde `/manager/login`.
  Llega con `2.4.0-zs3`.
- `0029-archive-force-range.patch`: `/chat/archiveChat` acepta `forceRange: true` con `lastActivity`: archiva con
  un rango armado solo con esa hora, sin buscar ni mandar la clave de un mensaje (`zsRange: 'forced'`). Lo usa
  zerosoft para reintentar un archivado que el teléfono no confirmó (lib/wa-archive-sync.ts, verifyArchivePushes):
  WhatsApp responde bien y descarta el cambio sin avisar cuando no reconoce la referencia o tiene el chat con el
  otro id del 1:1. Llega con `2.4.0-zs4`.
- `0030-chat-ephemeral.patch`: mensajes temporales en un chat 1:1. Evolution solo los cambiaba en grupos
  (`/group/toggleEphemeral`). Suma `POST /chat/toggleEphemeral/{instance}` con `{ number, expiration }` (segundos: 0,
  86400, 604800 o 7776000; mismo `apikey` que el resto de `/chat`), que manda el `EPHEMERAL_SETTING` como el teléfono
  (`disappearingMessagesInChat` de Baileys) y responde `{ success, expiration, key }`. Además, lo que sale a un 1:1
  con los mensajes temporales prendidos lleva `contextInfo.expiration`, como desde el teléfono (antes salía sin él y
  no desaparecía). Baileys no guarda el temporizador por chat: se recuerda cuando cambia (desde acá, el teléfono o el
  contacto) y, después de un reinicio, se lee del último mensaje guardado del chat. Un Evolution sin el parche
  responde 404 y zerosoft avisa que se cambia desde el teléfono. Llega con `2.4.0-zs5`.

**Qué imagen corre.** Cada parche llega a las líneas solo cuando el servicio de Railway usa la etiqueta nueva: el
workflow publica la imagen pero no cambia Railway. El 15/11 el servicio seguía en `2.3.7-zs4` (sin 0004 ni 0005)
después de publicarse `zs6`. Para ver cuál corre: `railway deployment list -p <proyecto> -s evolution --json`
(`meta.image`).

**Las claves viven en el disco del contenedor.** Con `CACHE_REDIS_ENABLED=false`, Evolution guarda en Postgres solo
`creds`; las sesiones de Signal, las pre-keys y las claves de app-state quedan en `/evolution/instances`. Al 15/11
ese camino tiene un volumen de Railway (el deploy lo muestra en `volumeMounts`), así que un deploy ya no las
borra. Sin el volumen, después de un deploy las líneas no podían leer ni mandar archivado (`failed to find key`)
hasta volver a vincularse.

## Secreto del webhook en un header

Desde el 17/11, al vincular (o volver a vincular) una línea de Inbox o Lines se registra el webhook como
`/api/{inbox|groups}/webhook/{id}` con el header `x-zerosoft-webhook-secret` (el campo `headers` del webhook, que
Evolution 2.3.7 manda en cada evento). Antes el secreto iba en la ruta (`/webhook/{id}/{secreto}`), que queda en los
logs de requests de Vercel. La ruta vieja se sigue aceptando: las instancias ya vinculadas siguen andando sin tocar
nada. Lo explica `lib/wa-webhook-secret.ts`.

**Pasar las instancias ya vinculadas (paso del dueño, no se hizo solo).** Con el trabajo de mantenimiento
`wa-webhook-header` (lib/wa-webhook-migrate.ts), que solo llama a `/webhook/set/{instancia}` de cada línea conectada
(no toca la sesión ni la vinculación):

1. En Vercel, `MAINTENANCE_JOBS=wa-webhook-header:dry`. El cron de cada minuto escribe
   `[maintenance] wa-webhook-header dry: inbox would migrate N of M …` (solo cuentas).
2. Cambiarla a `wa-webhook-header:apply` (espera a que el dry haya terminado). Mirar `migrated` y `failed`; una línea
   que falla sigue con la ruta vieja y se pasa sola la próxima vez que se vincule.
3. Sacar la variable. Para comprobar una línea: `GET /webhook/find/{instancia}` muestra la URL sin secreto y
   `headers`.
4. Cuando ninguna instancia use la ruta vieja (en los logs de Vercel no aparecen más POST a
   `/api/inbox/webhook/{id}/{…}` ni a `/api/groups/webhook/{id}/{…}` de Evolution), se puede borrar
   `app/api/inbox/webhook/[id]/[secret]`. La de Lines se queda: la usa la Cloud API de Meta, que no deja mandar
   headers propios (y firma cada evento con `X-Hub-Signature-256`).

## Pasar a 2.4.0 (paso del dueño)

La imagen `2.4.0-zs5` (con los parches hasta 0030) se publica sola al mergear, pero Railway sigue con la anterior (al 29/12, la última publicada
es `2.3.7-zs33`; confirmar cuál corre con `railway deployment list -s evolution --json`, `meta.image`). Antes de
cambiarla:

1. **Licencia.** Desde 2.4.0 Evolution pide activar una licencia (gratis) contra el servidor de Evolution
   Foundation. Sin activar, todas las rutas de negocio responden `503 LICENSE_REQUIRED` (mandar, archivar, QR...):
   las líneas quedarían mudas para zerosoft. Quedan abiertas `/license/*`, `/manager`, `/health` y `/server/ok`. Se
   activa una sola vez y queda guardada en la base (tabla `RuntimeConfig`); después anda aunque ese servidor no
   responda. Dos caminos:
   - antes del deploy, registrar un e-mail en Evolution Foundation y ponerlo en `EVOLUTION_OPERATOR_EMAIL` del
     servicio: al arrancar se activa solo (`POST /v1/register/auto`; si el e-mail no está registrado responde 404 y
     queda el camino manual);
   - o, apenas termina el deploy, abrir `https://<host de evolution>/manager/login` y completar el registro (las
     líneas no mandan nada hasta terminar).

   Cada 30 minutos manda un latido con el id de la instalación, la versión, el tiempo encendido y cuántos mensajes
   se mandaron y recibieron (solo cuentas, sin contenido ni números).
2. **Migraciones.** Al arrancar corre `db:deploy`: crea `RuntimeConfig`, pasa `Chat.name`, `Contact.pushName` y
   `Message.pushName` a `TEXT` y crea índices de la clave de `Message` con `CONCURRENTLY` (no traban escrituras pero
   pueden tardar con una tabla `Message` grande). Si uno queda `INVALID`, ver las notas de 2.4.0-rc3 en el
   CHANGELOG de Evolution.
3. **Variables.** Las `*_GROUP_UPDATE` (por ejemplo `WEBHOOK_EVENTS_GROUP_UPDATE`) pasan a llamarse
   `*_GROUPS_UPDATE`: el nombre viejo deja de leerse. Proxy o media por URL a una red interna se rechazan salvo
   `OUTBOUND_ALLOW_PRIVATE_NETWORK=true` (zerosoft manda URLs públicas; mirar si alguna línea usa un proxy
   interno). `fetchInstances` ya no devuelve tokens (zerosoft solo lee `ownerJid`). `ZS_MESSAGE_RECEIPTS` sigue
   igual; `ZS_GROUP_RECEIPT_WEBHOOKS` no hace falta.
4. **Cambiar la imagen** (la CLI `railway environment edit` responde "No changes" y no hace nada; va por la API):

   ```sh
   railway api 'mutation($s:String!,$e:String!,$i:String!){ serviceInstanceUpdate(serviceId:$s, environmentId:$e, input:{source:{image:$i}}) }' \
     --raw-var s=4e324b38-1e4d-4e0d-8828-2d4ad8cfa2d5 --raw-var e=bcdcdd24-76d3-425f-af92-5892df0343b8 \
     --raw-var i=ghcr.io/lschiaffino/zerosoft-evolution:2.4.0-zs5
   railway api 'mutation($s:String!,$e:String!){ serviceInstanceDeployV2(serviceId:$s, environmentId:$e) }' \
     --raw-var s=4e324b38-1e4d-4e0d-8828-2d4ad8cfa2d5 --raw-var e=bcdcdd24-76d3-425f-af92-5892df0343b8
   railway deployment list -s evolution --json   # meta.image tiene que decir 2.4.0-zs5
   ```

5. **Después:** activar la licencia si no se activó sola; mirar que cada línea siga `open`, que lleguen mensajes y
   que archivar desde zerosoft y desde el teléfono ande en las dos direcciones (`POST /chat/appState/{instancia}`
   para el diagnóstico). Probar con un teléfono el voto de una encuesta y la respuesta a un evento (0017 y 0020
   cambiaron la stanza).

**Volver atrás:** los mismos dos comandos con la etiqueta anterior (`--raw-var i=ghcr.io/lschiaffino/zerosoft-evolution:2.3.7-zs33`,
o la que mostraba `meta.image` antes). Lo que 2.4.0 cambió en la base es compatible con 2.3.7 (una tabla de más,
columnas `TEXT` e índices) y las sesiones de WhatsApp están en los mismos archivos del volumen: no hace falta volver
a vincular ni borrar ninguna instancia.

## Mantenimiento (automático)

El workflow corre todos los lunes:

- Si salió una versión nueva de Evolution y los parches aplican, abre un PR que sube `VERSION`. Al mergearlo se
  arma la imagen; en Railway se cambia la etiqueta de la imagen del servicio.
- Si los parches ya no aplican (Evolution cambió ese código), abre un issue en vez de publicar algo roto.
- Antes de armar la imagen corre los tests de Evolution con los parches (job `test`); si fallan, no publica.
- Que una versión nueva ya traiga lo de un parche se ve a mano, con el diff y las notas de la versión (como al
  pasar a 2.4.0: 0001, 0005, 0009, 0012, 0018 y 0023 se retiraron, y parte de 0004, 0007 y 0024).
