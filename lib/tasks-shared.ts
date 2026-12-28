/**
 * Tareas de la suite: constantes y tipos que usan el servidor y el cliente
 * (sin base). La lógica vive en lib/tasks.ts.
 */
export const TASK_PRIORITIES = ['', 'low', 'medium', 'high'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export function cleanPriority(v: unknown): TaskPriority {
  return typeof v === 'string' && (TASK_PRIORITIES as readonly string[]).includes(v) ? (v as TaskPriority) : '';
}

/**
 * Estado de la tarea, como el hs_task_status de HubSpot. Hecha es `done = 1`
 * (lo marca el check en un clic); los demás son estados de una tarea abierta
 * y se guardan en `task_status` ('' = no empezada).
 */
export const TASK_STATUSES = ['not_started', 'in_progress', 'waiting', 'deferred', 'completed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Lo que guarda `crm_activities.task_status` de una tarea abierta. */
export const OPEN_TASK_STATUSES = ['', 'in_progress', 'waiting', 'deferred'] as const;
export type StoredTaskStatus = (typeof OPEN_TASK_STATUSES)[number];

export function isTaskStatus(v: unknown): v is TaskStatus {
  return typeof v === 'string' && (TASK_STATUSES as readonly string[]).includes(v);
}

/** El estado de una fila: hecha si `done`; si no, el guardado ('' o desconocido = no empezada). */
export function taskStatusOf(row: { done?: number | boolean | null; task_status?: string | null }): TaskStatus {
  if (row.done === 1 || row.done === true) return 'completed';
  const s = row.task_status ?? '';
  return s === 'in_progress' || s === 'waiting' || s === 'deferred' ? s : 'not_started';
}

/** Un estado elegido → qué se guarda: si queda hecha y el estado abierto. */
export function storeTaskStatus(status: TaskStatus): { done: boolean; stored: StoredTaskStatus } {
  if (status === 'completed') return { done: true, stored: '' };
  return { done: false, stored: status === 'not_started' ? '' : status };
}

const HUBSPOT_STATUS: Record<TaskStatus, string> = {
  not_started: 'NOT_STARTED',
  in_progress: 'IN_PROGRESS',
  waiting: 'WAITING',
  deferred: 'DEFERRED',
  completed: 'COMPLETED',
};

/** hs_task_status de HubSpot → nuestro estado (vacío o desconocido = no empezada). */
export function taskStatusFromHubspot(raw: string | null | undefined): TaskStatus {
  const v = (raw ?? '').trim().toUpperCase();
  const hit = (Object.keys(HUBSPOT_STATUS) as TaskStatus[]).find((k) => HUBSPOT_STATUS[k] === v);
  return hit ?? 'not_started';
}

/** Nuestro estado → hs_task_status de HubSpot. */
export function taskStatusToHubspot(status: TaskStatus): string {
  return HUBSPOT_STATUS[status];
}

export const TASK_LINK_KINDS =['lines_chat', 'lines_message', 'chat_conversation', 'docs_page', 'track_issue'] as const;
export type TaskLinkKind = (typeof TASK_LINK_KINDS)[number];

/** Vínculos que se pueden agregar desde la API (Track se vincula al pasar la tarea a Track). */
export const API_LINK_KINDS = ['lines_chat', 'lines_message', 'chat_conversation', 'docs_page'] as const satisfies readonly TaskLinkKind[];

export function isTaskLinkKind(v: unknown): v is TaskLinkKind {
  return typeof v === 'string' && (TASK_LINK_KINDS as readonly string[]).includes(v);
}

/** App dueña del registro vinculado (para mostrarlo y para chequear acceso). */
export const LINK_APP: Record<TaskLinkKind, 'groups' | 'chat' | 'docs' | 'track'> = {
  lines_chat: 'groups',
  lines_message: 'groups',
  chat_conversation: 'chat',
  docs_page: 'docs',
  track_issue: 'track',
};

export interface TaskLink {
  kind: TaskLinkKind;
  refId: string;
  /** Nombre del registro (chat, página, issue); '' si ya no existe. */
  label: string;
  /** Texto corto extra: el mensaje de WhatsApp, el título del issue. */
  detail: string;
  href: string;
  app: (typeof LINK_APP)[TaskLinkKind];
  /** El registro ya no está (se borró): el vínculo queda pero sin link. */
  missing: boolean;
  /** Chat de Groups del vínculo (chat o mensaje), para el acceso por chat. */
  chatId?: string;
}

/**
 * El origen que se muestra en las listas: el chat de WhatsApp (con el mensaje
 * si salió de uno), la conversación de Chat, la página de Docs o el issue.
 */
export function primaryLink(links: TaskLink[] | undefined): TaskLink | null {
  if (!links?.length) return null;
  const live = links.filter((l) => !l.missing);
  const order: TaskLinkKind[] = ['lines_message', 'lines_chat', 'chat_conversation', 'docs_page', 'track_issue'];
  for (const k of order) {
    const hit = live.find((l) => l.kind === k);
    if (hit) return hit;
  }
  return null;
}

/** Quita lo que la persona no puede abrir (app sin acceso): sin nombre ni link. */
export function visibleLinks(links: TaskLink[], canUse: (app: TaskLink['app']) => boolean): TaskLink[] {
  return links.map((l) => (canUse(l.app) ? l : { ...l, label: '', detail: '', href: '' }));
}

