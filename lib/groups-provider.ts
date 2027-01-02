/**
 * Groups: la interfaz común de los proveedores de WhatsApp. Cada número del
 * workspace usa uno:
 *
 * - `cloud`: WhatsApp Cloud API de Meta (oficial). Chats 1:1, plantillas y
 *   media. No gestiona grupos (lib/groups-provider-cloud.ts).
 * - `waha` / `evolution`: un gateway HTTP open source autoalojado (WAHA o
 *   Evolution API) que abre una sesión de WhatsApp Web por QR. Es lo que
 *   permite crear grupos y manejar miembros (lib/groups-provider-bridge.ts).
 * - `managed`: Evolution API en un servidor nuestro (GROUPS_BRIDGE_URL y
 *   GROUPS_BRIDGE_KEY). La persona solo escanea el QR; cada número es una
 *   instancia propia con su token (lib/groups-provider-managed.ts).
 * - `sample`: el número de los datos de ejemplo. Nunca sale a la red: lo que
 *   se manda queda guardado como hecho (lib/groups-provider-sample.ts).
 * - `fake`: proveedor en memoria para tests y demo, solo con GROUPS_FAKE=1 y
 *   NODE_ENV=test o DEMO_MODE=true (lib/groups-provider-fake.ts).
 *
 * Los adaptadores reciben un `fetch` inyectable (tests con HTTP simulado) y
 * nunca incluyen credenciales en los errores: ProviderError lleva un código
 * corto y, a lo sumo, el status HTTP del proveedor.
 */
import type { RawNotice } from './wa-system-notices';
import type { MediaWire } from './wa-media-wire';
import type { LinkHqRef } from './wa-link-thumb';
import type { ForwardFlag } from './wa-forward';
import { createHmac, timingSafeEqual } from 'crypto';
import type { ContactCard, LocationInfo, MediaInfo, MediaKind } from './groups-media';
import type { WaEventInfo } from './wa-event';
import type { WaEventResponse } from './wa-event-rsvps';
import type { GatewayReceipt } from './wa-receipts';

export type ProviderKind = 'managed' | 'cloud' | 'waha' | 'evolution' | 'sample' | 'fake';
export const PROVIDER_KINDS: readonly ProviderKind[] = ['managed', 'cloud', 'waha', 'evolution', 'sample', 'fake'];

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface CloudConfig {
  phoneNumberId: string;
  accessToken: string;
  /** Firma de los webhooks (X-Hub-Signature-256). */
  appSecret: string;
  /** Token que Meta manda en la verificación GET del webhook. */
  verifyToken: string;
  /** WhatsApp Business Account: para listar plantillas. */
  wabaId?: string;
  apiVersion?: string;
}

export interface BridgeConfig {
  baseUrl: string;
  apiKey: string;
  /** Nombre de la sesión (WAHA) o de la instancia (Evolution). */
  session: string;
  /** Token propio de la instancia (solo `managed`: lo generamos al crearla). */
  instanceToken?: string;
}

export type ProviderConfig = Partial<CloudConfig & BridgeConfig>;

export interface ProviderCaps {
  /** Crear grupos, miembros, admins, links de invitación. */
  groups: boolean;
  /** Conexión por QR (sesión de WhatsApp Web). */
  qr: boolean;
  /** Plantillas aprobadas por Meta (fuera de la ventana de 24 h). */
  templates: boolean;
  /** Editar en WhatsApp un mensaje que mandamos (hasta 15 min). */
  edit: boolean;
  /** Borrar para todos un mensaje que mandamos. */
  deleteForAll: boolean;
  /**
   * Fijar mensajes en el chat de WhatsApp (si no, se fijan solo en Groups). WAHA siempre; Evolution con el parche 0016
   * de infra/evolution (sin él responde 404 y el mensaje queda fijado solo acá).
   */
  pin: boolean;
  /** Reenvío nativo (con la marca "Reenviado"); si no, se manda una copia. */
  forward: boolean;
  /** El proveedor avisa las llamadas de voz (registro en el chat). */
  calls: boolean;
  /** Mensajes temporales en grupos (Evolution sí, WAHA no lo expone). */
  ephemeral: boolean;
  /** Encuestas nativas de WhatsApp (la Cloud API de Meta no las tiene). */
  polls: boolean;
  /**
   * Votar desde la app en una encuesta del chat (sendPollVote). WAHA tiene POST /api/sendPollVote (los motores
   * GOWS y WEBJS; NOWEB responde que no lo implementa); Evolution con el parche 0017 de infra/evolution (sin él
   * responde 404 y la app vuelve a la nota de votar desde el teléfono); la Cloud API no tiene encuestas.
   */
  pollVote: boolean;
  /** Mandar tarjetas de contacto (vCard). */
  contacts: boolean;
  /** Mandar eventos de WhatsApp (sendEvent). Evolution con el parche 0015 de infra/evolution; WAHA y la Cloud API no. */
  events?: boolean;
  /**
   * Responder a un evento desde la app (Voy, Quizás, No voy; sendEventResponse). Evolution con el parche 0020 de
   * infra/evolution (sin él responde 404 y la app deja la nota de responder desde el teléfono); WAHA y la Cloud API no.
   */
  eventRespond?: boolean;
  /**
   * Cambiar o cancelar un evento que mandó la línea (sendEventEdit). Evolution con el parche 0022 de infra/evolution
   * (sin él responde 404 y la app avisa que se cambia desde el teléfono); WAHA y la Cloud API no.
   */
  eventEdit?: boolean;
  /** Pedirle al teléfono el historial de un chat (los mensajes que no llegaron). Evolution con los parches de infra/evolution. */
  fetchHistory?: boolean;
  /** "@all" en grupos: mencionar a todos los participantes (lib/wa-mention-all.ts). Evolution y WAHA; la Cloud API no tiene grupos. */
  mentionAll: boolean;
  /** Sacar la foto de un grupo (WAHA sí; Evolution solo la cambia). */
  pictureRemove?: boolean;
  /**
   * Archivar se sincroniza con WhatsApp en las dos direcciones (archiveChat y los avisos `archive` del teléfono).
   * Evolution sí (parches 0001 y 0004 de infra/evolution); WAHA y la Cloud API no: Ajustes lo dice.
   */
  archiveSync?: boolean;
  /** Vincular con un código de 8 caracteres en el teléfono en vez del QR (WhatsApp › Vincular con el número de teléfono). */
  pairing?: boolean;
  /** El perfil propio de la cuenta (foto, nombre e info), como Ajustes › Perfil de WhatsApp. Evolution y WAHA. */
  profile?: boolean;
}

export const PROVIDER_CAPS: Record<ProviderKind, ProviderCaps> = {
  // Cloud API: los mensajes no se editan ni se borran; las llamadas llegan por el webhook "calls" (Calling API).
  cloud: { groups: false, qr: false, templates: true, ephemeral: false, polls: false, pollVote: false, edit: false, deleteForAll: false, pin: false, forward: false, calls: true, contacts: false, mentionAll: false },
  waha: { groups: true, qr: true, templates: false, ephemeral: false, polls: true, pollVote: true, edit: true, deleteForAll: true, pin: true, forward: true, calls: true, contacts: false, mentionAll: true, pictureRemove: true, pairing: true, profile: true },
  // Evolution API v2 edita y borra; no tiene endpoint para fijar ni reenviar.
  evolution: { archiveSync: true, events: true, eventRespond: true, eventEdit: true, groups: true, qr: true, templates: false, ephemeral: true, polls: true, pollVote: true, edit: true, deleteForAll: true, pin: true, forward: false, calls: true, contacts: true, fetchHistory: true, mentionAll: true, pairing: true, profile: true },
  managed: { archiveSync: true, events: true, eventRespond: true, eventEdit: true, groups: true, qr: true, templates: false, ephemeral: true, polls: true, pollVote: true, edit: true, deleteForAll: true, pin: true, forward: false, calls: true, contacts: true, fetchHistory: true, mentionAll: true, pairing: true, profile: true },
  sample: { events: true, groups: true, qr: false, templates: false, ephemeral: true, polls: true, pollVote: false, edit: true, deleteForAll: true, pin: true, forward: true, calls: false, contacts: true, mentionAll: true, pictureRemove: true },
  fake: { archiveSync: true, events: true, eventRespond: true, eventEdit: true, groups: true, qr: true, templates: false, ephemeral: true, polls: true, pollVote: true, edit: true, deleteForAll: true, pin: true, forward: true, calls: true, contacts: true, fetchHistory: true, mentionAll: true, pictureRemove: true, pairing: true, profile: true },
};

export type ConnectStatus = 'pending' | 'qr' | 'connected' | 'disconnected' | 'error';

export interface ConnectState {
  status: ConnectStatus;
  /** QR como data URL (image/png) o texto crudo para dibujar. */
  qr?: string;
  phone?: string;
}

export interface SendResult {
  id: string;
}

export type MemberRole = 'member' | 'admin' | 'superadmin';

export interface Participant {
  phone: string;
  role: MemberRole;
  name?: string;
  /** Lid (dígitos) del participante, si el servidor lo da: sirve para nombrar las menciones "@<lid>". */
  lid?: string;
}

export interface GroupInfo {
  id: string;
  name: string;
  description?: string;
  participants?: Participant[];
  inviteLink?: string;
  /** Solo los admins mandan mensajes. */
  announce?: boolean;
  /** Solo los admins editan nombre, descripción y foto. */
  locked?: boolean;
}

/** Ajustes del grupo que se cambian en WhatsApp. `ephemeral` en segundos (0 apaga). */
export interface GroupSettingsPatch {
  announce?: boolean;
  locked?: boolean;
  ephemeral?: number;
}

/** Duraciones de mensajes temporales que acepta WhatsApp (segundos). */
export const EPHEMERAL_OPTIONS = [0, 86_400, 604_800, 7_776_000] as const;

export type ParticipantAction = 'add' | 'remove' | 'promote' | 'demote';

export interface ParticipantResult {
  phone: string;
  ok: boolean;
  error?: string;
}

export interface MediaInput {
  url: string;
  mimetype: string;
  filename: string;
  caption?: string;
  /** Tipo de mensaje de WhatsApp (planOutboundKind); sin él, sale del mimetype. */
  kind?: MediaKind;
  /** El archivo en base64 (subidas locales que el proveedor no puede bajar por URL). */
  base64?: string;
  /** Id en el proveedor del mensaje que se cita. */
  replyTo?: string;
  /** Video que WhatsApp reproduce como GIF (mudo, en loop, con la marca GIF): videoMessage.gifPlayback. */
  gifPlayback?: boolean;  /** Reenvío: sale con la marca "Reenviado" de WhatsApp (lib/wa-forward.ts). Solo al reenviar. */
  forward?: ForwardFlag;
  /**
   * Grupos: mencionados en el pie ("@<teléfono>" en `caption`), como en sendText. Solo foto, video y documento
   * (los tipos que WhatsApp muestra con texto abajo).
   */
  mentions?: string[];
  /** Grupos: "@all" en el pie menciona a todos los participantes (ProviderCaps.mentionAll). */
  mentionAll?: boolean;
}

/** El mensaje desde el que se le piden al teléfono los anteriores. `timestamp` en segundos. */
export interface HistoryAnchor {
  id: string;
  fromMe: boolean;
  timestamp: number;
  /** En un grupo, quién lo mandó (id de WhatsApp), si se sabe. */
  participant?: string;
}

/** Un archivo recibido que el proveedor puede bajar (getBase64FromMediaMessage en Evolution). */
export interface MediaRef {
  providerMessageId: string;
  chatId: string;
  fromMe: boolean;
  /** Clave y ubicación del archivo en WhatsApp (lib/wa-media-wire.ts): para bajarlo aunque el gateway no tenga el mensaje. */
  wire?: MediaWire;
}

export interface FetchedMedia {
  data: Buffer;
  mimetype: string;
  filename: string;
}

export interface Template {
  name: string;
  language: string;
  status: string;
  body: string;
}

export type InboundEvent =
  | {
      type: 'message';
      chatId: string;
      isGroup: boolean;
      chatName?: string;
      fromMe: boolean;
      senderPhone: string;
      senderName: string;
      providerMessageId: string;
      body: string;
      media?: {
        url: string;
        type: string;
        name: string;
        /** Lo que el proveedor necesita para bajar el archivo después (la key del mensaje). */
        fetchRef?: MediaRef;
        /** Tamaño, medidas, duración, nota de voz, páginas, miniatura (lo que mande el proveedor). */
        info?: MediaInfo;
      };
      /** Ubicación compartida (locationMessage / liveLocationMessage). */
      location?: LocationInfo;
      /** Tarjetas de contacto (contactMessage / contactsArrayMessage). */
      contacts?: ContactCard[];
      replyToProviderId?: string;
      timestamp?: string;
      /**
       * Mensaje viejo (historial al conectar o reimportar): se guarda sin
       * avisos, reglas, SLA ni marcas de "sin responder".
       */
      history?: boolean;
      /** Estado de entrega conocido de un mensaje propio (historial). */
      status?: 'sent' | 'delivered' | 'read';
      /** Encuesta creada en WhatsApp. */
      poll?: { question: string; options: string[]; multi: boolean };
      /** Evento de WhatsApp (eventMessage): el texto es su nombre (lib/wa-event.ts). */
      waEvent?: WaEventInfo;
      forwarded?: boolean;
      /** Cuántas veces se reenvió (contextInfo.forwardingScore), si WhatsApp lo dijo. */
      forwardingScore?: number;
      /** Vista previa del link que mandó WhatsApp con el texto (título, descripción, miniatura). */
      link?: LinkPreview;
      /** Datos de presentación: nota de voz, duración, ubicación, contacto compartido. */
      meta?: Record<string, unknown>;
      /**
       * Ids mencionados con "@" en el texto (contextInfo.mentionedJid): los
       * dígitos de un teléfono, o "<dígitos>@lid" para un lid. El texto trae
       * "@<esos dígitos>".
       */
      mentions?: string[];
      /** Lid (dígitos) de quien manda, cuando WhatsApp lo da además del teléfono (o en lugar de él). */
      senderLid?: string;
      /** Lid (dígitos) del chat 1:1 cuando vino como "@lid" y se resolvió al teléfono. */
      chatLid?: string;
      /**
       * Es de una conversación con Meta AI (un "@bot"): lo trae marcado (botMetadata, botMessageSecret,
       * botInvokeMessage). Si llegó con el id de la cuenta propia, no es del chat con uno mismo (lib/wa-self-chat.ts).
       */
      bot?: boolean;
    }
  /**
   * Nombre o foto de un contacto o grupo (historial, contactos de WhatsApp).
   * `lid` y `phone` (dígitos): la equivalencia entre el id anónimo y el
   * teléfono, cuando el servidor la da. `saved`: el nombre de la libreta del
   * teléfono (si no, `name` es el que la persona puso en su perfil).
   */
  | { type: 'contact'; chatId: string; name?: string; pictureUrl?: string; lid?: string; phone?: string; saved?: string }
  /** El chat se archivó o se sacó de archivados en WhatsApp (Evolution: CHATS_UPDATE / CHATS_UPSERT con `archived`). */
  | { type: 'archive'; chatId: string; archived: boolean }
  /**
   * El chat se marcó como leído o como no leído en el teléfono (Evolution: CHATS_UPDATE con `unreadCount` 0 o -1).
   * Abrir un chat 1:1 en el teléfono no pasa por acá: llega como el estado `read` de un mensaje recibido
   * (lib/wa-phone-read.ts).
   */
  | { type: 'read'; chatId: string; read: boolean }
  /**
   * Un estado de WhatsApp (una historia de 24 h, "status@broadcast"): de un contacto o propio (desde el teléfono).
   * `revoked`: lo borró quien lo publicó (`providerMessageId` es el del estado). lib/wa-statuses.ts.
   */
  | {
      type: 'story';
      /** Siempre "status@broadcast". */
      chatId: string;
      providerMessageId: string;
      fromMe: boolean;
      /** Teléfono (dígitos) de quien lo publicó; '' si solo vino su lid (va en authorLid) o es propio. */
      authorPhone: string;
      authorLid?: string;
      authorName: string;
      kind: 'text' | 'image' | 'video';
      /** El texto o el pie de la foto o el video. */
      body: string;
      /** Fondo de un estado de texto (#rrggbb). */
      bg?: string;
      media?: { type: string; fetchRef?: MediaRef };
      timestamp?: string;
      revoked?: boolean;
    }
  /** El contacto escribe, graba un audio, está en línea o se fue (Evolution: PRESENCE_UPDATE). */
  | { type: 'presence'; chatId: string; who: string; state: 'composing' | 'recording' | 'available' | 'unavailable' | 'paused' }
  | {
      type: 'reaction';
      chatId: string;
      targetProviderMessageId: string;
      emoji: string;
      senderPhone: string;
      senderName: string;
      fromMe: boolean;
      /** Cuándo reaccionó (si el proveedor lo dice): una reacción vieja que llega tarde (un reintento) no pisa una nueva. */
      at?: string;
    }
  /**
   * Tildes de un mensaje. `chatId` solo cuando la confirmación vino de un chat 1:1 por lid ("<lid>@lid"): si el
   * mensaje está en el chat de un teléfono, ese lid es de ese teléfono (lib/wa-dedupe-run.ts).
   */
  | { type: 'status'; providerMessageId: string; status: 'sent' | 'delivered' | 'read' | 'failed'; chatId?: string; /** Un audio escuchado (PLAYED): llega como 'read'. */ played?: boolean }
  /** Alguien editó un mensaje (texto nuevo). `at`: cuándo, si el proveedor lo dice (una edición vieja no pisa una nueva). */
  | { type: 'edit'; chatId: string; providerMessageId: string; body: string; at?: string }
  /** Alguien borró un mensaje para todos. */
  | { type: 'revoke'; chatId: string; providerMessageId: string }
  /**
   * Alguien fijó o desfijó un mensaje en el chat de WhatsApp (desde el teléfono, otra persona del chat o el eco de uno
   * de zerosoft): pinInChatMessage. `at`: cuándo, si el proveedor lo dice.
   */
  | { type: 'pin'; chatId: string; providerMessageId: string; pinned: boolean; at?: string; durationSec?: number; /** Quién lo fijó: "me", teléfono o "<dígitos>@lid" (el aviso "Ana fijó un mensaje"). */ by?: string }
  /**
   * Un mensaje de sistema de WhatsApp ("Tu código de seguridad con Ana cambió", "Llamada perdida", mensajes
   * temporales, link de invitación…): lib/wa-system-notices.ts. `providerMessageId`: el id del stub (no se repite).
   * `history`: vino con el historial (no sube el chat ni cambia ajustes).
   */
  | { type: 'notice'; chatId: string; providerMessageId: string; notice: RawNotice; at?: string; history?: boolean }
  /**
   * WhatsApp entregó un mensaje que no se pudo descifrar (Evolution con el
   * parche 0002: MESSAGES_UPSERT con `zsUndecryptable`). Falta en el chat
   * hasta que el teléfono lo reenvíe o llegue con el historial
   * (lib/wa-history-gaps.ts). `timestamp`: ISO, si WhatsApp la dio.
   */
  | { type: 'missing'; chatId: string; messageId: string; fromMe: boolean; timestamp?: string }
  | {
      type: 'call';
      chatId: string;
      callId: string;
      direction: CallDirection;
      status: CallStatus;
      senderPhone: string;
      senderName?: string;
      durationSec?: number;
      /** URL de la grabación si el proveedor la da (ninguno de los actuales la da). */
      recordingUrl?: string;
      isVideo?: boolean;
      timestamp?: string;
    }
  | {
      type: 'poll_vote';
      chatId: string;
      /** Id del mensaje de la encuesta en el proveedor. */
      pollProviderMessageId: string;
      /** Teléfono (dígitos) de quien votó; '' si WhatsApp solo dio su lid (va en voterLid). */
      voterPhone: string;
      voterName: string;
      /** Lid (dígitos) de quien votó, si WhatsApp lo dio: con la libreta se pasa a su teléfono. */
      voterLid?: string;
      /** El voto es de la cuenta misma (desde el teléfono, o el eco de uno mandado desde la app). */
      fromMe?: boolean;
      /** Opciones elegidas (nombres o índices); vacío = sacó su voto. */
      options: Array<string | number>;
    }
  /**
   * Respuesta a un evento de WhatsApp (Voy, Quizás, No voy), ya descifrada por el servidor (parche 0019 de
   * infra/evolution). Los mismos campos de quién respondió que un voto (lib/wa-event-rsvps.ts).
   */
  | {
      type: 'event_response';
      chatId: string;
      /** Id del mensaje del evento en el proveedor. */
      eventProviderMessageId: string;
      voterPhone: string;
      voterName: string;
      voterLid?: string;
      fromMe?: boolean;
      response: WaEventResponse;
      /** Cuándo respondió (la hora de WhatsApp): una respuesta vieja (del historial) no pisa una más nueva. */
      at?: string;
    }
  /**
   * Un evento de WhatsApp cambiado o cancelado después de mandarlo, ya descifrado por el servidor (parche 0021 de
   * infra/evolution): el evento nuevo entero (lib/wa-event-edit.ts). `at`: cuándo se cambió.
   */
  | { type: 'event_edit'; chatId: string; eventProviderMessageId: string; waEvent: WaEventInfo; at?: string }
  /**
   * Cambio de participantes de un grupo. `author`: quién lo hizo (teléfono, "<dígitos>@lid" o vacío si
   * WhatsApp no lo dice). Remove de uno mismo es "salió"; add sin autor, "se unió con el link".
   */
  | { type: 'participants'; chatId: string; action: ParticipantAction; phones: string[]; author?: string }
  /**
   * Un grupo nuevo para la cuenta (Evolution: GROUPS_UPSERT) o un cambio de asunto, descripción, foto o
   * ajustes (groups.update con el parche 0008 de infra/evolution, con quién lo hizo). `owner`/`author`: teléfono o
   * "<dígitos>@lid". `creation`: segundos. Ajustes: `on` para solo admins escriben (announce) o editan la info
   * (locked); `seconds` para los mensajes temporales (0 los apaga).
   */
  | {
      type: 'group';
      chatId: string;
      event: 'create' | 'subject' | 'description' | 'icon' | 'announce' | 'locked' | 'ephemeral';
      /** La foto: true si la sacaron. */
      removed?: boolean;
      subject?: string;
      owner?: string;
      author?: string;
      creation?: number;
      phones?: string[];
      on?: boolean;
      seconds?: number;
    }
  | { type: 'session'; status: ConnectStatus; qr?: string; phone?: string };

export type CallDirection = 'in' | 'out';
/** ringing: sonando; answered: atendida; ended: terminó (con duración si se sabe); missed y rejected: no se atendió. */
export type CallStatus = 'ringing' | 'answered' | 'ended' | 'missed' | 'rejected';

export interface WebhookRequest {
  headers: Headers;
  rawBody: string;
}

/** Un chat del historial del proveedor (para importar al conectar). */
export interface HistoryChat {
  /** Id tal como lo guarda el proveedor (puede ser "@lid"): con él se piden los mensajes. */
  remoteJid: string;
  /** Id que usamos nosotros (el de teléfono cuando el proveedor lo conoce). */
  chatId: string;
  isGroup: boolean;
  name: string;
  pictureUrl: string;
  unread: number;
  /** Archivado en WhatsApp (si el servidor lo informa). */
  archived?: boolean;
  /** Último mensaje (segundos). */
  lastAt: number;
  /**
   * El último mensaje del chat como lo trae la lista de chats del servidor (Evolution: lastMessage). Llega aunque el
   * servidor no tenga guardado el resto del historial: con él la bandeja muestra la vista previa y la hora reales.
   */
  last?: Extract<InboundEvent, { type: 'message' }>;
}

export interface HistoryContact {
  chatId: string;
  name: string;
  pictureUrl: string;
  /** Nombre en la libreta del teléfono, si el servidor lo distingue del de perfil. */
  saved?: string;
  /** Lid (dígitos), si el contacto lo trae. */
  lid?: string;
  /** Teléfono (dígitos), también cuando chatId es un "@lid". */
  phone?: string;
}

/**
 * Lectura del historial que el gateway ya guardó (Evolution con base de
 * datos): chats, mensajes recientes de cada uno, contactos y fotos. Solo
 * lectura y paginado, para importarlo en tandas.
 */
export interface HistorySource {
  chats(page: number, size: number): Promise<HistoryChat[]>;
  /** Los últimos `limit` mensajes del chat, ya normalizados (history: true). */
  messages(remoteJid: string, limit: number, page?: number): Promise<InboundEvent[]>;
  /**
   * Una página del historial completo del chat (page 1 = los `size` más nuevos)
   * y si hay más viejos. La usa la importación de todo el historial de Inbox.
   */
  messagePage?(remoteJid: string, size: number, page: number): Promise<{ events: InboundEvent[]; more: boolean; total: number }>;
  contacts(page: number, size: number): Promise<HistoryContact[]>;
  /** URL pública de la foto de perfil ('' si no tiene o no se ve). */
  picture(chatId: string): Promise<string>;
}

/** Vista previa de un link (la arma el teléfono que manda el mensaje). */
export interface LinkPreview {
  url: string;
  title: string;
  description?: string;
  /** Miniatura chica como data URL (JPEG). */
  thumbnail?: string;
  /** Imagen grande que subió el teléfono (lib/wa-link-thumb.ts): se baja una vez al llegar. */
  hq?: LinkHqRef;
}

/** Datos de un chat para mostrar (como "Info del contacto" o "Info del grupo" en WhatsApp). */
export interface ChatInfo {
  /** Asunto del grupo o nombre del perfil ('' si no se ve). */
  name: string;
  /** Descripción del grupo o "info" (estado) del contacto. */
  about: string;
  /** URL de la foto en el servidor de WhatsApp ('' si no tiene o no se ve). */
  pictureUrl: string;
  /** Participantes con teléfono conocido (los "@lid" sin teléfono no vienen). `lid` y `name` si el servidor los da. */
  participants?: Array<{ phone: string; role: MemberRole; lid?: string; name?: string }>;
  /** Participantes que solo traen un lid (sin teléfono a la vista): sirven para nombrar menciones. */
  lidParticipants?: Array<{ lid: string; name?: string }>;
  /** Cantidad total de participantes (también los que no traen teléfono). */
  size?: number;
  /** Creación del grupo (segundos). */
  createdAt?: number;
  /** Quién creó el grupo: teléfono (dígitos) o "<dígitos>@lid", si el servidor lo dice. */
  owner?: string;
  isBusiness?: boolean;
  /** Grupo: solo los admins mandan mensajes. */
  announce?: boolean;
  /** Grupo: solo los admins editan nombre, descripción, foto y mensajes temporales. */
  locked?: boolean;
  /** Grupo: mensajes temporales en segundos (0 apagados), si el servidor lo dice. */
  ephemeral?: number;
}

/**
 * El mensaje de referencia para archivar en WhatsApp: Baileys (chatModify)
 * arma la acción de app-state con la clave completa y la hora en segundos, y
 * en un grupo un mensaje ajeno necesita quién lo mandó (`participant`).
 */
export interface ArchiveRef {
  id: string;
  fromMe: boolean;
  /** Hora del mensaje en segundos (epoch). */
  timestamp: number;
  /** Grupo, mensaje recibido: el id de quien lo mandó ("<tel>@s.whatsapp.net" o "<lid>@lid"). */
  participant?: string;
}

/** Lo que informa el gateway del estado de app-state de la línea (sin claves: solo si están y qué versión leyó). */
export interface ArchiveHealthProbe {
  /** 'open' cuando el socket está conectado. */
  connection: string;
  /** La cuenta tiene id de su clave de app-state (lo manda el teléfono al vincular). */
  hasKeyId: boolean;
  /** Esa clave está guardada. Sin ella no se lee ni se firma ningún cambio de archivado. */
  hasKey: boolean;
  /** Claves que Baileys buscó y no estaban (cambios cifrados con claves viejas). */
  missingKeys: number;
  /** Versión leída de `regular_low` (la colección donde viven archivado y fijado); null si nunca se pudo leer. */
  regularLow: number | null;
}

/** "Confirmaciones de lectura" de WhatsApp: 'all' prendidas, 'none' apagadas. */
export type ReadReceiptsSetting = 'all' | 'none';

export interface PrivacySettings {
  readReceipts: ReadReceiptsSetting;
}

/** Quién ve algo (WhatsApp › Privacidad): todos, mis contactos, mis contactos excepto…, nadie. */
export type PrivacyAudience = 'all' | 'contacts' | 'contact_blacklist' | 'none';

/**
 * Ajustes › Privacidad de WhatsApp completos, con los nombres de Baileys/Evolution: `last` (última vez), `online`
 * ('all' o 'match_last_seen': igual que la última vez), `profile` (foto), `status` (info), `groupadd` (quién te
 * agrega a grupos: sin 'none') y `readreceipts`.
 */
export interface FullPrivacySettings {
  last: PrivacyAudience;
  online: 'all' | 'match_last_seen';
  profile: PrivacyAudience;
  status: PrivacyAudience;
  groupadd: Exclude<PrivacyAudience, 'none'>;
  readreceipts: ReadReceiptsSetting;
}

/**
 * El perfil propio de la cuenta en WhatsApp (Ajustes › Perfil): el nombre que ven los contactos, la info ("about") y
 * la URL de la foto en el servidor de WhatsApp ('' sin foto). Lo que el servidor no dice llega como ''.
 */
export interface OwnProfile {
  name: string;
  about: string;
  pictureUrl: string;
}

/** Cambios al perfil propio. `picture`: la foto nueva en base64 (JPEG cuadrado), null la saca. */
export interface OwnProfilePatch {
  name?: string;
  about?: string;
  picture?: { data: string; mimetype: string } | null;
}

export interface GroupsProvider {
  readonly kind: ProviderKind;
  /** Nombre, foto y datos de un chat (grupo: asunto, descripción y participantes; persona: perfil). */
  chatInfo?(chatId: string): Promise<ChatInfo | null>;
  /**
   * Foto de perfil de una persona ("<tel>@s.whatsapp.net" o "<lid>@lid"): la URL en el servidor de
   * WhatsApp, '' si no tiene o no se ve (privacidad). Lanza ProviderError si el servidor falla
   * (rate_limited: WhatsApp pide esperar), para no tomar eso como "sin foto".
   */
  profilePicture?(chatId: string): Promise<string>;
  /** Bloquear o desbloquear un contacto en WhatsApp. */
  blockContact?(chatId: string, block: boolean): Promise<void>;
  /**
   * ¿Ese teléfono tiene WhatsApp? `jid`: el id del chat que WhatsApp le da (puede
   * diferir del número escrito). null si el proveedor no lo pudo decir. Solo
   * los proveedores que lo saben sin mandar nada (Evolution).
   */
  checkNumber?(phone: string): Promise<{ exists: boolean; jid?: string } | null>;
  /**
   * Archivar o sacar de archivados un chat en WhatsApp. `last`: el mensaje más
   * nuevo del chat (WhatsApp arma la acción con su clave y su hora).
   * `activity`: la última actividad del chat en segundos, para cuando no hay
   * ningún mensaje de referencia (Evolution con el parche 0027 arma un rango
   * sin mensajes con esa hora).
   * `opts.forceRange`: mandar el rango solo con la hora (la del último mensaje, o `activity`), sin la clave de un
   * mensaje: para un envío que el teléfono no tomó con la referencia (parche 0029 de infra/evolution).
   */
  archiveChat?(chatId: string, archive: boolean, last?: ArchiveRef, altId?: string, activity?: number, opts?: { forceRange?: boolean }): Promise<void>;
  /**
   * ¿La línea puede leer y mandar cambios de archivado? Lectura barata del estado de app-state del gateway, sin mandar
   * nada a WhatsApp (Evolution con el parche 0010 de infra/evolution: POST /chat/appState). null si el gateway no lo
   * informa (otra versión). Lo usa lib/wa-archive-health.ts.
   */
  archiveHealth?(): Promise<ArchiveHealthProbe | null>;
  /** Presencia propia en un chat (escribiendo, grabando) y suscribirse a la del otro (escribiendo, en línea). */
  sendPresence?(chatId: string, state: 'composing' | 'recording' | 'paused', ms: number): Promise<void>;
  readonly caps: ProviderCaps;
  /**
   * Cierra y vuelve a abrir el socket de WhatsApp de la sesión, sin desvincularla (Evolution: /instance/restart).
   * Al reconectar, WhatsApp entrega lo que tenía retenido. Lo usa lib/wa-delivery-delay.ts con una línea que recibe
   * en tandas.
   */
  restart?(): Promise<void>;
  /**
   * Mensajes que el gateway guardó entre dos horas (segundos Unix), del más viejo al más nuevo, hasta `limit`, como
   * eventos en vivo. Para recuperar lo que no llegó por el webhook mientras una línea recibía con demora.
   */
  recentMessages?(fromSec: number, toSec: number, limit: number): Promise<InboundEvent[]>;
  /** Historial guardado en el gateway (solo Evolution y el QR administrado). */
  history?: HistorySource;
  /**
   * Le pide al teléfono el historial de un chat (caps.fetchHistory). Con
   * Evolution la respuesta llega después por el webhook (MESSAGES_SET, como
   * historial); un proveedor que la tiene en el momento la devuelve en
   * `events`. `after` (segundos): el pedido se ancla en el primer mensaje
   * posterior, para que entre lo que falta antes de él. `anchor`: el mensaje
   * exacto desde el que se piden los anteriores (el más viejo que tenemos),
   * aunque el gateway no lo tenga guardado; `anchorId` en la respuesta dice
   * desde cuál pidió de verdad (un gateway sin ese parche usa uno suyo).
   */
  fetchHistory?(chatId: string, opts: { count: number; after?: number; anchor?: HistoryAnchor }): Promise<{ requestId?: string; events?: InboundEvent[]; anchorId?: string }>;
  /**
   * Suma al webhook ya registrado los eventos que falten (EVOLUTION_EVENTS), con la misma URL. Las
   * instancias vinculadas antes de sumar un evento no lo reciben hasta que se registra de nuevo.
   * true si lo actualizó.
   */
  syncWebhookEvents?(): Promise<boolean>;
  /**
   * Arranca la sesión (o valida las credenciales) y registra el webhook.
   * `headers`: los que el servidor tiene que mandar en cada evento (el secreto,
   * lib/wa-webhook-secret.ts); un proveedor que no los soporta los ignora.
   */
  connect(webhookUrl: string, headers?: Record<string, string>): Promise<ConnectState>;
  /**
   * Vuelve a registrar el webhook (URL, headers y eventos) sin tocar la
   * sesión. Solo los proveedores que mandan headers propios (Evolution, WAHA,
   * el QR administrado).
   */
  setWebhook?(webhookUrl: string, headers: Record<string, string>): Promise<void>;
  state(): Promise<ConnectState>;
  /**
   * Código para vincular desde el teléfono sin escanear el QR (WhatsApp › Dispositivos vinculados › Vincular con el
   * número de teléfono). La sesión tiene que estar arrancada (connect). `phone`: el número de ese teléfono, con
   * código de país. Solo si caps.pairing.
   */
  pairingCode?(phone: string): Promise<string>;
  disconnect(): Promise<void>;
  /** `mentions`: teléfonos mencionados con "@teléfono" en el texto (grupos). */
  /** `linkPreview: false`: sin vista previa del link (la persona la sacó en el composer). */
  /** `forward`: reenvío, sale con la marca "Reenviado" de WhatsApp (lib/wa-forward.ts). Solo al reenviar. */
  sendText(chatId: string, text: string, opts?: { replyTo?: string; mentions?: string[]; mentionAll?: boolean; linkPreview?: boolean; forward?: ForwardFlag }): Promise<SendResult>;
  sendMedia(chatId: string, media: MediaInput): Promise<SendResult>;
  react(chatId: string, providerMessageId: string, emoji: string, fromMe: boolean): Promise<void>;
  sendTemplate(chatId: string, name: string, language: string, params: string[]): Promise<SendResult>;
  /** Encuesta nativa (solo si caps.polls). */
  sendPoll?(chatId: string, poll: { question: string; options: string[]; multi: boolean }): Promise<SendResult>;
  /**
   * Vota en una encuesta del chat como la cuenta (solo si caps.pollVote). `options`: los nombres elegidos; vacío
   * saca el voto. El voto nuevo reemplaza al anterior, como en WhatsApp. `{ confirmed: true }`: ya salió y no va a
   * volver un eco por el webhook (Evolution con el parche 0017), así que el voto deja de estar "mandándose".
   */
  sendPollVote?(chatId: string, pollProviderMessageId: string, options: string[]): Promise<void | { confirmed: true }>;
  /** Evento de WhatsApp (solo si caps.events): nombre, cuándo, dónde y descripción (lib/wa-event.ts). */
  sendEvent?(chatId: string, event: WaEventInfo): Promise<SendResult>;
  /**
   * Responde a un evento del chat como la cuenta (solo si caps.eventRespond). La nueva reemplaza a la anterior, como en
   * WhatsApp. `{ confirmed: true }`: ya salió y no vuelve un eco (Evolution con el parche 0020). ProviderError
   * 'not_found': el servidor no tiene el evento (llegó antes de vincular la línea).
   */
  sendEventResponse?(chatId: string, eventProviderMessageId: string, response: WaEventResponse): Promise<void | { confirmed: true }>;
  /**
   * Cambia o cancela (`event.canceled`) un evento que mandó la cuenta (solo si caps.eventEdit): `event` es el evento
   * nuevo entero (lib/wa-event.ts, editedEvent). Sale y no vuelve eco. ProviderError 'unsupported': el servidor no lo
   * sabe hacer (Evolution sin el parche 0022); 'not_found': el servidor no tiene el evento o ya no se puede cambiar.
   */
  editEvent?(chatId: string, eventProviderMessageId: string, event: WaEventInfo): Promise<void>;
  /** Tarjeta de contacto (vCard) nativa de WhatsApp. */
  sendContact?(chatId: string, contacts: Array<{ name: string; phone: string }>): Promise<SendResult>;
  /**
   * Tildes azules: marca leídos en WhatsApp los mensajes recibidos de un chat.
   * Pasa siempre por el "marcar leído" del servidor (Evolution
   * /chat/markMessageAsRead → Baileys readMessages), nunca por un recibo armado
   * a mano: con las confirmaciones de lectura apagadas en el teléfono, Baileys
   * manda 'read-self' (solo los otros dispositivos propios se enteran) y el otro
   * no ve tildes azules, igual que en WhatsApp.
   */
  markRead?(chatId: string, messageIds: string[]): Promise<void>;
  /**
   * Privacidad de la cuenta en WhatsApp (por ahora solo "Confirmaciones de
   * lectura"). null si el servidor no lo dijo. Solo Evolution (y el QR
   * administrado) y el falso: WAHA no tiene un equivalente.
   */
  privacySettings?(): Promise<PrivacySettings | null>;
  /** El perfil propio (caps.profile). `phone`: el número de la cuenta, en dígitos. null si el servidor no lo dijo. */
  ownProfile?(phone: string): Promise<OwnProfile | null>;
  /** Cambia el perfil propio en WhatsApp (caps.profile): nombre, info y foto, en ese orden. */
  updateOwnProfile?(patch: OwnProfilePatch): Promise<void>;
  /**
   * Ajustes › Privacidad completos de la cuenta (lib/wa-privacy-settings.ts). null si el servidor no los dio todos.
   * Evolution (y el QR administrado) y el falso.
   */
  fullPrivacy?(): Promise<FullPrivacySettings | null>;
  /** Cambia la privacidad de la cuenta en WhatsApp. Evolution pide los seis a la vez. */
  updatePrivacy?(settings: FullPrivacySettings): Promise<void>;
  /**
   * Las confirmaciones por persona ("Leído por", "Entregado a") de un mensaje
   * propio en un grupo. Solo Evolution con el parche 0014 de infra/evolution
   * (el gateway las guarda y las da a pedido, sin webhooks) y el falso. null si
   * el gateway no las da (sin el parche o con el parche apagado: 404).
   */
  messageReceipts?(chatId: string, providerMessageId: string): Promise<GatewayReceipt[] | null>;
  listTemplates(): Promise<Template[]>;
  /** Baja un archivo recibido (solo los proveedores que lo dejan, con tope de tamaño). */
  fetchMedia?(ref: MediaRef, maxBytes: number): Promise<FetchedMedia>;
  /**
   * Publica un estado de texto propio para todos los contactos (Evolution: POST /message/sendStatus). Solo Evolution
   * y el falso. `bg`: fondo #rrggbb.
   */
  postTextStatus?(text: string, bg: string): Promise<{ providerMessageId: string }>;
  listGroups(): Promise<GroupInfo[]>;
  createGroup(name: string, phones: string[]): Promise<GroupInfo>;
  participants(groupId: string): Promise<Participant[]>;
  updateParticipants(groupId: string, action: ParticipantAction, phones: string[]): Promise<ParticipantResult[]>;
  inviteLink(groupId: string, revoke?: boolean): Promise<string>;
  updateGroup(groupId: string, patch: { name?: string; description?: string }): Promise<void>;
  /** Edita un mensaje propio (caps.edit). */
  editMessage(chatId: string, providerMessageId: string, text: string): Promise<void>;
  /** Borra para todos un mensaje propio (caps.deleteForAll). */
  deleteMessage(chatId: string, providerMessageId: string): Promise<void>;
  /**
   * Fija o desfija un mensaje en WhatsApp (caps.pin). `key`: de quién es el mensaje (propio, o el teléfono o lid de
   * quien lo mandó en un grupo), para el gateway que lo necesita si no lo tiene guardado (Evolution). Un gateway que
   * no sabe fijar (Evolution sin el parche 0016) tira ProviderError('unsupported') y el mensaje queda fijado solo acá.
   */
  pinMessage(chatId: string, providerMessageId: string, pin: boolean, key?: PinKey): Promise<void>;
  /** Reenvío nativo a otro chat (caps.forward). */
  forwardMessage(toChatId: string, fromChatId: string, providerMessageId: string): Promise<SendResult>;
  /** Solo admins escriben, solo admins editan, mensajes temporales. */
  updateGroupSettings(groupId: string, patch: GroupSettingsPatch): Promise<void>;
  /** Foto del grupo desde una URL pública (null la saca). */
  setGroupPicture(groupId: string, image: { url: string; mimetype: string } | null): Promise<void>;
  /** Entra al grupo con el código o link de invitación. */
  joinGroup(inviteCode: string): Promise<{ id: string; name?: string }>;
  leaveGroup(groupId: string): Promise<void>;
  /** Firma o token del webhook. `secret` es el del número (va en el header o, en la ruta vieja, en la URL). */
  verifyWebhook(req: WebhookRequest, secret: string): boolean;
  parseWebhook(body: unknown): InboundEvent[];
}

export type ProviderErrorCode =
  | 'unsupported'
  | 'auth_failed'
  | 'not_connected'
  | 'not_found'
  | 'invalid_config'
  | 'invalid_phone'
  | 'rate_limited'
  | 'provider_error'
  /** La cuenta no es admin del grupo: WhatsApp no le deja agregar, quitar ni cambiar admins. */
  | 'not_group_admin'
  /** La línea no puede mandar cambios de app-state (archivar): le falta la clave o su estado se rompió. Se vuelve a vincular. */
  | 'app_state_unavailable'
  | 'unreachable';

/** De quién es el mensaje que se fija: propio, o en un grupo el teléfono (dígitos) o "<dígitos>@lid" de quien lo mandó. */
export interface PinKey {
  fromMe: boolean;
  sender?: string;
  /** Cuánto dura el pin en WhatsApp (segundos: 24 horas, 7 o 30 días). Sin él, 30 días. */
  durationSec?: number;
}

export class ProviderError extends Error {
  constructor(
    public code: ProviderErrorCode,
    public httpStatus?: number,
  ) {
    super(code);
    this.name = 'ProviderError';
  }
  /** Motivo que dio el gateway, reducido a una etiqueta (lib/wa-media-wire.ts); nunca el texto. */
  reason?: 'message_not_found' | 'offline' | 'media_gone' | 'timeout' | InviteFailure;
}

/**
 * Por qué no se pudo entrar a un grupo con el link: el link no existe o lo
 * reiniciaron, la línea ya está en el grupo, o el grupo pide que un admin
 * apruebe y quedó la solicitud.
 */
export type InviteFailure = 'invite_invalid' | 'already_member' | 'approval_required';

/** El texto de error de WhatsApp (Baileys) al aceptar una invitación → la etiqueta, sin guardar el texto. */
export function inviteFailureOf(text: string): InviteFailure | undefined {
  const t = String(text ?? '').toLowerCase();
  if (/conflict|already/.test(t)) return 'already_member';
  if (/approval/.test(t)) return 'approval_required';
  if (/not-authorized|not_authorized|item-not-found|gone|revoked|invalid|bad-request|not found/.test(t)) return 'invite_invalid';
  return undefined;
}

/** Status HTTP del proveedor → código nuestro (sin leer ni repetir el cuerpo). */
export function errorFromStatus(status: number): ProviderError {
  if (status === 401 || status === 403) return new ProviderError('auth_failed', status);
  if (status === 404) return new ProviderError('not_found', status);
  if (status === 429) return new ProviderError('rate_limited', status);
  return new ProviderError('provider_error', status);
}

// ---------- Helpers compartidos ----------

/**
 * Solo dígitos: "+54 9 11 5555-0000" → "5491155550000". Un id de WhatsApp
 * "@lid" (identificador anónimo, no es un teléfono) da vacío: nunca se
 * muestra ni se usa como número.
 */
export function phoneDigits(raw: string): string {
  const s = String(raw ?? '');
  if (isLidJid(s) || isBotJid(s)) return '';
  return s.replace(/@.*$/, '').replace(/[^\d]/g, '');
}

/** "123456789012345@lid": id anónimo de WhatsApp (no es un teléfono). */
export function isLidJid(raw: string): boolean {
  return /@lid$/i.test(String(raw ?? '').trim());
}

/** "<dígitos>@bot": un bot de WhatsApp (Meta AI y sus personajes). Tampoco es un teléfono. */
export function isBotJid(raw: string): boolean {
  return /@bot$/i.test(String(raw ?? '').trim());
}

/**
 * El chat de Meta AI en WhatsApp. Lo que se habla con Meta AI desde el
 * teléfono llega con el id de la cuenta propia (Baileys pone el remitente como
 * chat cuando el destinatario es un "@bot"); se pasa a este chat
 * (lib/wa-self-chat.ts). El historial ya lo trae con este id.
 */
export const META_AI_JID = '867051314767696@bot';

/** Dígitos de un id "@lid" ('' si no es un lid). */
export function lidDigits(raw: string): string {
  const s = String(raw ?? '').trim();
  return isLidJid(s) ? s.replace(/@.*$/, '').replace(/[^\d]/g, '') : '';
}

/** Número válido para WhatsApp (E.164 sin "+": 8 a 15 dígitos). */
export function isValidPhone(raw: string): boolean {
  const d = phoneDigits(raw);
  return d.length >= 8 && d.length <= 15;
}

/** "123-456@g.us" o "1203630...@g.us" → grupo. */
export function isGroupJid(id: string): boolean {
  return /@g\.us$/.test(id);
}

/** Comparación en tiempo constante de dos strings. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length || ab.length === 0) return false;
  return timingSafeEqual(ab, bb);
}

/** HMAC hex de `body` con `key`. */
export function hmacHex(algo: 'sha256' | 'sha512', key: string, body: string): string {
  return createHmac(algo, key).update(body, 'utf8').digest('hex');
}

/**
 * Teléfonos pegados → uno por elemento. Separan comas, punto y coma y saltos
 * de línea; los espacios solo separan si el pedazo tiene más dígitos que un
 * teléfono ("+1 555 000 1001" es uno, "+15550001001 +15550002002" son dos).
 */
export function splitPhones(raw: string | string[]): string[] {
  const chunks = (Array.isArray(raw) ? raw : [raw]).flatMap((r) => String(r ?? '').split(/[\n,;|]+/));
  const out: string[] = [];
  for (const c of chunks) {
    const t = c.trim();
    if (!t) continue;
    if (phoneDigits(t).length > 15) out.push(...t.split(/\s+/).filter(Boolean));
    else out.push(t);
  }
  return out;
}

/** Lista de teléfonos pegada (comas, espacios, saltos, punto y coma) → dígitos únicos. */
export function parsePhoneList(raw: string | string[]): { valid: string[]; invalid: string[] } {
  const parts = splitPhones(raw);
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const p of parts) {
    if (isValidPhone(p)) {
      const d = phoneDigits(p);
      if (!valid.includes(d)) valid.push(d);
    } else invalid.push(p);
  }
  return { valid, invalid };
}

/** "https://chat.whatsapp.com/AbC123" o "AbC123" → "AbC123" (vacío si no parece un código). */
export function inviteCodeFrom(raw: string): string {
  const t = String(raw ?? '').trim();
  const m = /chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9_-]{6,64})/.exec(t);
  const code = m ? m[1] : t;
  return /^[A-Za-z0-9_-]{6,64}$/.test(code) ? code : '';
}

export function unsupported(): never {
  throw new ProviderError('unsupported');
}
