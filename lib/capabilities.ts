/**
 * Permisos puntuales que un admin le da a un member, encima de su rol, app
 * por app (diseño: docs/permissions-model.md).
 *
 * El rol dice lo general (lib/roles.ts). Una capacidad suma una sola cosa
 * concreta que hoy es de admins, sin hacer admin a la persona. Dos familias
 * valen para cada app del workspace, con la clave `<app>.<tipo>` (la app por
 * su nombre público: `lines` para Lines, cuya clave interna es `groups`):
 * - `<app>.invite`: invitar personas al workspace como member con acceso solo
 *   a esa app.
 * - `<app>.people`: gestionar quién usa la app (incluye invitar): dar o quitar
 *   esa app a members que ya están.
 * Y capacidades propias de una app, como `lines.numbers.manage`.
 *
 * Reglas:
 * - owner y admin tienen todas las capacidades sin que nadie se las dé.
 * - un member tiene las que figuran en team_members.capabilities, y solo si
 *   además puede usar la app de la capacidad: sus apps de Miembros y Apps del
 *   workspace (`blockedApps` de la sesión).
 * - un guest no tiene ninguna (aunque quede algo guardado).
 * - solo owner y admins dan o quitan capacidades (members.manage sobre esa
 *   persona), y un admin solo las de apps que puede dar.
 * - quitarle una app a alguien borra sus capacidades de esa app.
 *
 * Para sumar una capacidad propia: agregarla a CUSTOM con su app, sus textos en
 * messages/<locale>/settings.json (`members.perm.caps.<clave con _>.label`,
 * `.help` y `.confirm`) y chequearla en el servidor con `can(user, '<clave>')`.
 *
 * Solo depende del registro de apps: lo usan también la pantalla de Miembros y los tests.
 */
import { PRODUCT_CONFIG, isAlwaysOnApp, type ProductKey } from './products';

/** Apps cuyas capacidades se pueden dar: todas menos las personales de cada persona (Inbox). */
type DelegableApp = Exclude<ProductKey, 'inbox'>;
/** Nombre de la app en la clave: el público (Lines), no el interno (groups). */
type AppSlug = Exclude<DelegableApp, 'groups'> | 'lines';

export const CAPABILITY_KINDS = ['invite', 'people'] as const;
export type CapabilityKind = (typeof CAPABILITY_KINDS)[number] | 'custom';

const CUSTOM = [
  {
    key: 'lines.numbers.manage',
    /** App que tiene que poder usar la persona para que la capacidad valga. */
    app: 'groups',
    kind: 'custom',
    /** Dar esta capacidad pide confirmación en la pantalla. */
    confirmGrant: true,
  },
  {
    /**
     * Admin de Lines sin ser admin del workspace (lib/groups-http.ts `linesAdmin`): las líneas que ve, campos,
     * tickets y SLA. No toca accesos ni visibilidad, equipos, integraciones (Slack, Freshdesk, Zoho, HubSpot
     * mandan chats de todas las líneas afuera), webhooks, contactos internos, exportar ni importar, y no ve más
     * chats que antes.
     */
    key: 'lines.admin',
    app: 'groups',
    kind: 'custom',
    confirmGrant: true,
  },
  {
    /**
     * Exportar del CRM sin ser admin (app/api/crm/export y la de reuniones): los listados, la vista y lo
     * elegido en la tabla, en CSV, Excel o JSON. Solo sale lo que la persona ve: su alcance de registros
     * y las propiedades que su permiso por campo le deja ver.
     */
    key: 'crm.export',
    app: 'crm',
    kind: 'custom',
    confirmGrant: true,
  },
] as const satisfies ReadonlyArray<{ key: string; app: DelegableApp; kind: 'custom'; confirmGrant: boolean }>;

export type Capability = `${AppSlug}.${(typeof CAPABILITY_KINDS)[number]}` | (typeof CUSTOM)[number]['key'];

export interface CapabilityDef {
  key: Capability;
  app: DelegableApp;
  kind: CapabilityKind;
  confirmGrant: boolean;
}

export function capabilitySlug(app: string): string {
  return app === 'groups' ? 'lines' : app;
}

/** Apps con capacidades, en el orden del registro de apps. */
export const CAPABILITY_APPS: readonly DelegableApp[] = (Object.keys(PRODUCT_CONFIG) as ProductKey[]).filter(
  (k): k is DelegableApp => !isAlwaysOnApp(k),
);

/** Todas las capacidades: por app, las dos familias y después las propias de esa app. */
export const CAPABILITIES: readonly CapabilityDef[] = CAPABILITY_APPS.flatMap((app) => [
  ...CAPABILITY_KINDS.map((kind) => ({ key: `${capabilitySlug(app)}.${kind}` as Capability, app, kind, confirmGrant: true })),
  ...CUSTOM.filter((c) => c.app === app).map((c) => ({ ...c }) as CapabilityDef),
]);

const BY_KEY: ReadonlyMap<string, CapabilityDef> = new Map(CAPABILITIES.map((c) => [c.key, c]));

export function isCapability(value: unknown): value is Capability {
  return typeof value === 'string' && BY_KEY.has(value);
}

export function capabilityDef(key: Capability): CapabilityDef {
  return BY_KEY.get(key) as CapabilityDef;
}

/** La capacidad de una familia para una app (`capabilityFor('groups', 'invite')` = 'lines.invite'). */
export function capabilityFor(app: string, kind: (typeof CAPABILITY_KINDS)[number]): Capability | null {
  const key = `${capabilitySlug(app)}.${kind}`;
  return isCapability(key) ? key : null;
}

/** Clave para los textos de una capacidad propia (next-intl no acepta puntos dentro de una clave). */
export function capabilityMessageKey(key: Capability): string {
  return key.replace(/\./g, '_');
}

/**
 * Textos de una capacidad: las familias comparten `capsFamily.<tipo>` con el
 * nombre de la app; las propias tienen `caps.<clave con _>`.
 */
export function capabilityMessage(key: Capability): { base: string; values: { app: string } } {
  const def = capabilityDef(key);
  const app = PRODUCT_CONFIG[def.app].name;
  if (def.kind === 'custom') return { base: `caps.${capabilityMessageKey(key)}`, values: { app } };
  return { base: `capsFamily.${def.kind}`, values: { app } };
}

/**
 * Lista limpia desde lo guardado (JSON) o lo que llega en un pedido: solo
 * claves conocidas, sin repetidas, en el orden del registro.
 */
export function parseCapabilities(raw: unknown): Capability[] {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  const set = new Set(value.filter(isCapability));
  return CAPABILITIES.map((c) => c.key).filter((k) => set.has(k));
}

export function serializeCapabilities(caps: readonly string[]): string {
  return JSON.stringify(parseCapabilities([...caps]));
}

/** Quien actúa, como lo ve la regla: rol, apps habilitadas, apps cortadas y capacidades guardadas. */
export interface CapabilityActor {
  role: string | null | undefined;
  apps?: unknown;
  caps?: unknown;
  /**
   * Apps que la plataforma o Apps del workspace le cortan (la sesión lo trae
   * resuelto, `blockedAppsFor`). Una capacidad de una app cortada no vale.
   */
  blockedApps?: readonly string[] | null;
}

function appAllowed(apps: unknown, app: string): boolean {
  if (apps == null || apps === '*' || apps === '') return true;
  if (Array.isArray(apps)) return apps.includes('*') || apps.includes(app);
  if (typeof apps === 'string') {
    try {
      return appAllowed(JSON.parse(apps), app);
    } catch {
      return true;
    }
  }
  return false;
}

/** ¿El member puede usar la app de verdad? Sus apps de Miembros y lo que no le corta el workspace. */
function usesApp(actor: CapabilityActor, app: string): boolean {
  if (actor.blockedApps?.includes(app)) return false;
  return appAllowed(actor.apps, app);
}

/**
 * ¿Tiene la capacidad? Owner y admin, siempre; member, si se la dieron (o una
 * que la incluye: `<app>.people` incluye `<app>.invite`) y usa la app; guest, nunca.
 */
export function hasCapability(actor: CapabilityActor, key: Capability): boolean {
  const role = actor.role;
  if (role === 'owner' || role === 'admin') return true;
  if (role !== 'member') return false;
  const def = BY_KEY.get(key);
  if (!def) return false;
  const held = parseCapabilities(actor.caps);
  const people = def.kind === 'invite' ? capabilityFor(def.app, 'people') : null;
  if (!held.includes(key) && !(people && held.includes(people))) return false;
  return usesApp(actor, def.app);
}

function appsWith(actor: CapabilityActor, kind: (typeof CAPABILITY_KINDS)[number]): DelegableApp[] {
  if (actor.role !== 'member') return [];
  return CAPABILITY_APPS.filter((app) => {
    const key = capabilityFor(app, kind);
    return key ? hasCapability(actor, key) : false;
  });
}

/**
 * Apps a las que `actor` puede invitar gente por una capacidad (`<app>.invite`
 * o `<app>.people`). Owner y admin invitan por su rol, no por acá: devuelve []
 * para ellos. Un member solo con la capacidad y la app en uso.
 */
export function inviteAppsOf(actor: CapabilityActor): string[] {
  return appsWith(actor, 'invite');
}

/** Apps cuya gente gestiona `actor` por `<app>.people` (solo members; owner y admin, por su rol). */
export function peopleAppsOf(actor: CapabilityActor): string[] {
  return appsWith(actor, 'people');
}
