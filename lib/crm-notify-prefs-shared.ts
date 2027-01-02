/**
 * Avisos del CRM por persona: qué evento le llega por qué canal (la bandeja de
 * avisos y el email). La parte pura que usan el servidor y la pantalla.
 *
 * Por defecto todo llega a la bandeja, como antes. Por email, lo que ya
 * mandaba su email (las menciones y los recordatorios de tareas); el resto,
 * si la persona lo prende, llega con un email corto con el mismo texto.
 * Los avisos de calidad de datos (problemas nuevos en el workspace) son solo
 * para admins y empiezan apagados: se prenden desde CRM › Calidad de datos.
 */
export const CRM_NOTIFY_EVENTS = ['assigned', 'mention', 'taskDue', 'form', 'quote', 'approval', 'documentView', 'sequence', 'follow', 'dataQuality'] as const;
export type CrmNotifyEvent = (typeof CRM_NOTIFY_EVENTS)[number];

export const CRM_NOTIFY_CHANNELS = ['inbox', 'email'] as const;
export type CrmNotifyChannel = (typeof CRM_NOTIFY_CHANNELS)[number];

export type CrmNotifyPrefs = Record<CrmNotifyEvent, Record<CrmNotifyChannel, boolean>>;

/** Eventos que ya mandan su propio email (con su texto y su link). */
export const OWN_EMAIL_EVENTS: ReadonlySet<CrmNotifyEvent> = new Set(['mention', 'taskDue']);

/** Eventos que empiezan apagados en los dos canales (hay que pedirlos). */
export const OPT_IN_EVENTS: ReadonlySet<CrmNotifyEvent> = new Set(['dataQuality']);

/** Eventos solo para admins del workspace (la pantalla de avisos no se los muestra al resto). */
export const ADMIN_ONLY_EVENTS: ReadonlySet<CrmNotifyEvent> = new Set(['dataQuality']);

export function defaultCrmNotifyPrefs(): CrmNotifyPrefs {
  const out = {} as CrmNotifyPrefs;
  for (const e of CRM_NOTIFY_EVENTS) out[e] = OPT_IN_EVENTS.has(e) ? { inbox: false, email: false } : { inbox: true, email: OWN_EMAIL_EVENTS.has(e) };
  return out;
}

/**
 * Lo guardado (JSON parcial) sobre los valores por defecto. Lo que no es un
 * evento, un canal o un booleano se ignora.
 */
export function mergeCrmNotifyPrefs(base: CrmNotifyPrefs, raw: unknown): CrmNotifyPrefs {
  const out = {} as CrmNotifyPrefs;
  for (const e of CRM_NOTIFY_EVENTS) out[e] = { ...base[e] };
  if (!raw || typeof raw !== 'object') return out;
  for (const [e, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!(CRM_NOTIFY_EVENTS as readonly string[]).includes(e) || !v || typeof v !== 'object') continue;
    for (const c of CRM_NOTIFY_CHANNELS) {
      const flag = (v as Record<string, unknown>)[c];
      if (typeof flag === 'boolean') out[e as CrmNotifyEvent][c] = flag;
    }
  }
  return out;
}

/** Solo lo que difiere del valor por defecto (lo que se guarda). */
export function crmNotifyPrefsDiff(prefs: CrmNotifyPrefs): Partial<Record<CrmNotifyEvent, Partial<Record<CrmNotifyChannel, boolean>>>> {
  const base = defaultCrmNotifyPrefs();
  const out: Partial<Record<CrmNotifyEvent, Partial<Record<CrmNotifyChannel, boolean>>>> = {};
  for (const e of CRM_NOTIFY_EVENTS) {
    for (const c of CRM_NOTIFY_CHANNELS) {
      if (prefs[e][c] !== base[e][c]) (out[e] ??= {})[c] = prefs[e][c];
    }
  }
  return out;
}
