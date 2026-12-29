# Evolution API con parches de zerosoft

Las líneas de WhatsApp de Lines e Inbox corren sobre [Evolution API](https://github.com/EvolutionAPI/evolution-api)
(Railway, proyecto `zerosoft-groups-whatsapp`, servicio `evolution`). Esta carpeta arma una imagen de Evolution con
los parches de `patches/` aplicados sobre su código fuente, para lo que la versión oficial todavía no resuelve.

| Archivo | Qué es |
|---|---|
| `VERSION` | La versión de Evolution (etiqueta del repo oficial) sobre la que se aplican los parches. |
| `PATCH_LEVEL` | Sube cuando cambian los parches sin cambiar la versión. |
| `patches/*.patch` | Diffs contra el código fuente, en orden. |

La imagen sale como `ghcr.io/lschiaffino/zerosoft-evolution:<VERSION>-zs<PATCH_LEVEL>` (y `:latest`), desde
`.github/workflows/evolution-image.yml`.

## Parches

- `0001-chats-update-forward-state.patch`: el webhook `CHATS_UPDATE` solo mandaba el id del chat
  (`{ remoteJid, instanceId }`), así que archivar, fijar o leer un chat desde el teléfono nunca llegaba a zerosoft.
  Ahora manda también `archived`, `pinned` y `unreadCount` cuando WhatsApp los informa. Propuesto a Evolution; se
  saca cuando una versión oficial lo traiga.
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
    uno por uno (`groupMetadata`), con decenas de `rate-overlimit` por línea en cada reinicio. Ahora la metadata que
    ya vino se guarda en la caché; cada grupo tiene un solo pedido en vuelo; un cambio de participantes hace un pedido
    (antes dos); `/group/participants` responde desde la caché (1 h, renovada con cada evento del grupo); y después de
    un `rate-overlimit` no se le pide metadata a WhatsApp por un minuto.
  - **Archivar no miente.** `/chat/archiveChat` y `/chat/markChatUnread` responden `409` con
    `app_state_unavailable: missing_key | sync_failed | not_connected` (en `response.message`) cuando la línea no
    tiene su clave de app-state o no puede sincronizar `regular_low`. Antes Baileys armaba el cambio sobre un estado
    vacío, WhatsApp no lo aplicaba y Evolution respondía "archivado". zerosoft lo muestra como "volvé a vincular la
    línea". Una cuenta cuyo `regular_low` nunca tuvo cambios también da `sync_failed` (caso raro).

- `0005-baileys-skip-patch-mac.patch` (sobre el `Dockerfile`, porque Baileys vive en `node_modules`): Baileys
  7.0.0-rc.9 valida siempre el MAC de cada patch de app-state y, si uno no da (`Invalid patch mac`), borra el estado
  de `regular_low` y no lo vuelve a leer; el archivado del teléfono deja de llegar. El 15/11 pasó en la línea del
  dueño 7 minutos después de vincularla de cero, con un patch escrito por el teléfono (no por zerosoft). Baileys
  7.0.0-rc14 usa `appStateMacVerification.patch` (false por defecto, como WhatsApp Web) y saltea lo que no puede
  leer; el parche hace lo mismo con un `sed` después de `npm ci`, y el build falla si la línea cambió. Se saca al
  pasar a una versión de Evolution con Baileys rc14 o posterior.

- `0006-fetch-history-given-anchor.patch`: `POST /chat/fetchHistory/{instance}` acepta `anchor: { id, fromMe?, timestamp,
  participant? }` (segundos): el mensaje exacto desde el que se piden los anteriores, aunque Evolution no lo tenga
  guardado. Sin esto el ancla se busca en la base de Evolution (el primer mensaje posterior a `after`), y después de
  volver a vincular una línea la instancia es nueva y no tiene los mensajes viejos: el ancla caía en uno más nuevo y
  WhatsApp volvía a mandar lo que zerosoft ya tenía. Lo usa "Cargar mensajes anteriores" de Inbox y Lines. La
  respuesta lleva `given: true` y el `anchor` que se usó. Un Evolution sin este parche ignora el campo.

- `0007-archive-last-message-filter.patch`: `/chat/archiveChat` y `/chat/markChatUnread` sin `lastMessage` buscan el
  último mensaje del chat con `{ key: { remoteJid } }`, un filtro que Prisma no acepta sobre la columna JSON `key`:
  respondían 500 siempre (en producción, cada archivado de zerosoft era un 500 y después un 201 con la referencia
  nuestra). Ahora filtra por path (`key.remoteJid`, y si no hay, `key.remoteJidAlt`), como el resto del servicio.

- `0008-group-updates-reach-webhook.patch`: los cambios de un grupo hechos en el teléfono (o por otra persona)
  llegan al webhook:
  - **Asunto y descripción.** Baileys los emite como `groups.update` (con `author`), pero el filtro del webhook de
    la instancia comparaba el evento `GROUPS_UPDATE` contra la opción `GROUP_UPDATE` (la única que acepta la
    validación) y nunca coincidía. Ahora `GROUP_UPDATE` en los eventos de la instancia recibe `groups.update`.
  - **Solo cambios.** Al conectar, Baileys emite la metadata completa de todos los grupos por `groups.update`:
    eso ya no sale por el webhook (eran megas por línea); se sigue guardando en la caché como en 0004.
  - **Foto del grupo.** Llegaba solo como mensaje de sistema sin contenido (GROUP_CHANGE_ICON), que Evolution
    descartaba. Ahora sale como `GROUPS_UPDATE` con `{ id, picture: 'changed' | 'removed', author, authorPn }`.

  zerosoft lo lee en `parseEvolutionWebhook` (`groups.update` → `{ type: 'group' }`, lib/wa-group-events.ts).

- `0009-sticker-animated.patch`: los stickers animados llegaban quietos.
  - `/message/sendSticker` pasa el archivo por sharp y decidía si era animado mirando si el texto del pedido decía
    `.webp` o `.gif`: en base64 nunca lo dice, así que convertía sin `animated` y salía solo el primer cuadro. Ahora,
    sin nombre que mirar, se fija en el archivo (GIF, o WebP con el chunk `ANIM`).
  - El `StickerMessage` salía sin `isAnimated` (Evolution no se lo pasaba a Baileys), y WhatsApp lo dibuja quieto.
    Ahora va `isAnimated: true` cuando el WebP que sale es animado.

  zerosoft además manda los WebP ya listos de la colección en base64 con `notConvertSticker: true` (lo acepta la
  versión oficial; `evolutionStickerBody` en lib/groups-media.ts), así salen tal cual. Sin este parche ese camino ya
  conserva la animación del archivo, pero el mensaje no lleva `isAnimated`.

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
  - cuando Baileys no puede leer una colección de app-state, el motivo sale en el log como error (antes iba en
    nivel info, que no se guarda, y la línea dejaba de archivar sin rastro);
  - un `REMOVE` sobre una entrada que el estado local no tiene ya no tira la colección entera (`tried remove, but
    no previous op`: dos intentos y Baileys abandonaba `regular_low`, también en líneas recién vinculadas). Se
    saltea ese cambio, como WhatsApp Web y Baileys 7.0.0-rc14 (`sed` sobre `chat-utils.js`; el build falla si la
    línea cambió);
  - un registro que no se puede descifrar (`bad decrypt`) ya no tira la colección entera. El 18/11 la línea del
    dueño, recién vinculada, no pudo leer nunca `regular_low` por un registro así en su snapshot, y no archivaba en
    ninguna dirección. Ese registro se saltea, pero su MAC igual entra en el hash de la colección (el hash se arma
    con los MAC, no con el contenido), así el estado local sigue igual al del teléfono. Baileys 7.0.0-rc14 también
    lo saltea, pero sin sumar el MAC;
  - `POST /chat/appState/{instance}` (sin cuerpo, mismo `apikey`) responde el diagnóstico sin tocar nada ni mostrar
    claves: `{ connection, hasKeyId, hasKey, missingKeys, keysAsked, versions: { regular_low, ... } }`.

- `0011-group-receipts-reach-webhook.patch` (retirado el 19/11): mandaba al webhook los tildes de "entregado" y
  "leído" de los mensajes propios en grupos. Salió en `zs18` el 18/11 y a la hora y media la línea de Inbox empezó a
  mandar tandas de 150 a 200 avisos juntos que saturaron la base de zerosoft; se volvió a `zs17`. No quedó probado
  que fuera la causa, pero era el único cambio. Para reponerlo hace falta un tope de avisos por minuto. El parche
  está en el historial de git.
- `0012-skip-mutations-without-key.patch`: un cambio de app-state cifrado con una clave que la línea no tiene ya no
  tira la colección. El 19/11 la línea de Inbox recibió un cambio de `regular_low` firmado con una clave del
  teléfono que nunca le llegó (y el teléfono no respondió al pedido de 0010): Baileys cortaba con "failed to find
  key", la colección quedaba sin versión y la línea no archivaba en ninguna dirección. Ahora ese cambio se saltea y
  su MAC igual entra en el hash, así los demás cambios se leen y se mandan. Lo que decía el cambio salteado no se
  llega a saber (si era un archivado hecho en el teléfono, ese no aparece). Cuenta por clave en
  `globalThis.__zsAppStateNoKey`.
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
  - en el `Dockerfile`, un `sed` hace que Baileys guarde "escuchado" (audio) como `playedTimestamp` en vez de
    `readTimestamp` (el build falla si la línea cambió).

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

- `0018-gif-playback.patch`: los GIF de la pestaña GIFs llegan como GIF. WhatsApp manda un GIF como un video MP4 con
  `videoMessage.gifPlayback` (mudo, en loop y con la marca GIF); Evolution 2.3.7 lo fijaba siempre en `false`, así que
  llegaba como un video común. Ahora `/message/sendMedia` con `mediatype: 'video'` acepta `gifPlayback: true` (también
  como texto `'true'` en multipart) y lo pasa al mensaje; sin el campo sigue en `false` como antes. La rama `develop`
  de Evolution ya lo lee del pedido: el parche se saca al pasar a una versión que lo traiga. zerosoft lo manda desde
  hace tiempo al mandar un GIF o reenviar uno (`sendMedia` en lib/groups-provider-bridge.ts, Lines e Inbox); un
  Evolution sin este parche lo ignora.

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

- `0023-ack-status-stanza.patch` (sobre el `Dockerfile`, porque Baileys vive en `node_modules`): confirma (ack) los
  nodos `<status>` que Baileys 7.0.0-rc.9 no conoce. WhatsApp empezó a mandar los estados (historias) de los contactos
  a algunas cuentas como un `<status>` suelto en vez de `<message from="status@broadcast">`. Sin confirmarlo, WhatsApp
  retiene todo lo demás detrás (el socket sigue "abierto" y no llega nada), a los 50 minutos corta el stream
  (`stream errored out` con `<ack class="status" type="media">`), al reconectar entrega de golpe lo retenido y vuelve
  a mandar el mismo `<status>`. Pasó en la línea de Inbox del dueño desde el 7/12: webhooks en tandas cada 50
  minutos, con el mismo id de estado pedido una y otra vez. Volver a vincular no lo arregla (el próximo estado de
  un contacto lo repite). Es [Baileys #2858](https://github.com/WhiskeySockets/Baileys/issues/2858), arreglado en
  Baileys 7.0.1 (#2958); Evolution 2.3.8 sigue con rc.9, así que actualizar Evolution no alcanza. Acá solo se
  confirma el `<status>` (sin leerlo, guardarlo ni mandarlo al webhook), también los que llegan en la tanda offline
  (por `processNode`, con `status` en el mapa de nodos offline, envuelto en `try/catch` para no trabar la cola).
  Cuenta en `globalThis.__zsStatusAcks`. El build falla si cambian las líneas de referencia. Se saca al pasar a una
  versión de Evolution con Baileys 7.0.1 o posterior. Del lado de la app, lib/wa-delivery-delay.ts detecta una línea
  que recibe en tandas, la reinicia sola (`/instance/restart`, hasta 3 veces) y si no alcanza pide volver a
  vincularla.

- `0024-offline-queue-survives-bad-node.patch` (sobre el `Dockerfile`): la tanda offline (lo que WhatsApp guardó
  mientras el socket estaba caído) se procesa en una cola de a un nodo, y en Baileys 7.0.0-rc.9 un nodo que tira error
  la traba para siempre (`isProcessing` queda en `true`): nada de lo que viene detrás se confirma, WhatsApp retiene
  todo, a los 50 minutos corta el stream (`stream errored out` con `<ack class="notification" type="encrypt">`), al
  reconectar manda la misma tanda y se vuelve a trabar. Mismo síntoma que 0023, otra causa. El nodo que lo disparó el
  16/12 (con `zs31`): un "cambió de número" en un grupo (notificación `modify`), que Baileys arma con los JID crudos en
  `messageStubParameters` y después lee con `JSON.parse` (`Unexpected non-whitespace character after JSON at position
  15`, en `process-message.js`). Reiniciar no lo arregla: la tanda vuelve igual. Acá un error en un nodo offline se
  anota (`unexpected error in 'processing offline node <tipo>'`, cuenta en `globalThis.__zsOfflineNodeErrors`) y la
  cola sigue, y los parámetros que no son JSON se leen como el JID que son (`{ id, phoneNumber }`). El build falla si
  cambian las líneas de referencia. Se saca al pasar a una versión de Evolution con un Baileys que lo resuelva.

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

## Mantenimiento (automático)

El workflow corre todos los lunes:

- Si salió una versión nueva de Evolution y los parches aplican, abre un PR que sube `VERSION`. Al mergearlo se
  arma la imagen; en Railway se cambia la etiqueta de la imagen del servicio.
- Si los parches ya no aplican (Evolution cambió ese código), abre un issue en vez de publicar algo roto.
- Si la versión nueva ya trae el arreglo, abre un issue para volver a la imagen oficial.
