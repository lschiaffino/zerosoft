/**
 * Scopes de las API keys (puro: lo usan el servidor, la UI de keys y la doc).
 * Una key guarda '*' (todos: las keys anteriores a los scopes) o una lista
 * separada por espacios. `:write` incluye `:read` del mismo recurso.
 */
export const API_SCOPES = [
  'crm:read',
  'crm:write',
  'links:read',
  'links:write',
  'cal:read',
  'cal:write',
  'agents:run',
  'robots:run',
  'flows:run',
  'chat:read',
  'chat:write',
  'groups:read',
  'groups:write',
  'voice:read',
  'voice:write',
  'track:read',
  'track:write',
  'docs:read',
  'docs:write',
  'talk:read',
  'talk:write',
  'boards:read',
  'boards:write',
  'design:read',
  'shop:read',
  'shop:write',
  'hiring:read',
  'sign:read',
  'analytics:read',
  'analytics:write',
  'bi:read',
  'bi:write',
  'social:read',
  'social:write',
  'people:read',
  'books:read',
  'books:write',
  'forms:read',
  'send:read',
  'calls:read',
  'calls:write',
  'notes:read',
  'notes:write',
  'inbox:read',
  'inbox:write',
] as const;
export type ApiScope = (typeof API_SCOPES)[number];

/**
 * Permiso aparte y explícito para usar el MCP unificado con una key. No es de la
 * lista de arriba: '*' y las keys anteriores no lo tienen y siguen solo con v1.
 */
export const MCP_KEY_SCOPE = 'mcp';

export function keyHasMcpAccess(raw: string | null | undefined): boolean {
  return (raw ?? '').split(/[\s,]+/).includes(MCP_KEY_SCOPE);
}

export function isApiScope(v: string): v is ApiScope {
  return (API_SCOPES as readonly string[]).includes(v);
}

/**
 * Scopes que hay que tildar a propósito: '*' (las keys de siempre y "todos") no los incluye. Son los del Inbox, que es
 * personal (correo y WhatsApp de una persona): una key vieja no gana acceso a esos mensajes por agregarse la ruta.
 */
export const OPT_IN_SCOPES: readonly ApiScope[] = ['inbox:read', 'inbox:write'];

/** Lo que vale '*': todos menos los opt-in. */
export const DEFAULT_SCOPES: readonly ApiScope[] = API_SCOPES.filter((s) => !OPT_IN_SCOPES.includes(s));

/** Lista guardada → scopes efectivos ('*' → todos menos los opt-in, que se suman si vienen al lado). Ignora valores desconocidos. */
export function parseScopes(raw: string | null | undefined): ApiScope[] {
  const value = (raw ?? '*').trim();
  if (value === '*' || value === '') return [...DEFAULT_SCOPES];
  const tokens = value.split(/[\s,]+/);
  const listed = tokens.filter(isApiScope);
  return [...new Set(tokens.includes('*') ? [...DEFAULT_SCOPES, ...listed.filter((s) => OPT_IN_SCOPES.includes(s))] : listed)];
}

/** Scopes elegidos → valor a guardar ('*' si están todos los de siempre, más los opt-in elegidos). */
export function serializeScopes(scopes: readonly string[]): string {
  const valid = [...new Set(scopes.filter(isApiScope))];
  if (DEFAULT_SCOPES.every((s) => valid.includes(s))) return ['*', ...OPT_IN_SCOPES.filter((s) => valid.includes(s))].join(' ');
  return API_SCOPES.filter((s) => valid.includes(s)).join(' ');
}

/** ¿Alcanzan los scopes de la key para `required`? write implica read. */
export function hasScope(granted: readonly ApiScope[], required: ApiScope): boolean {
  if (granted.includes(required)) return true;
  if (required.endsWith(':read')) {
    const write = required.replace(/:read$/, ':write') as ApiScope;
    return granted.includes(write);
  }
  return false;
}

/** App de cada scope (prefijo antes de ':'), para el acceso por app del workspace. */
export const SCOPE_APP: Record<string, string> = {
  crm: 'crm',
  links: 'link',
  cal: 'cal',
  agents: 'agents',
  robots: 'robots',
  flows: 'flow',
  chat: 'chat',
  groups: 'groups',
  voice: 'voice',
  track: 'track',
  docs: 'docs',
  talk: 'talk',
  boards: 'board',
  design: 'design',
  shop: 'shop',
  analytics: 'pulse',
  bi: 'analytics',
  social: 'social',
  hiring: 'hiring',
  people: 'people',
  books: 'books',
  sign: 'sign',
  forms: 'forms',
  send: 'send',
  calls: 'calls',
  fleet: 'fleet',
  inbox: 'inbox',
};

/** Solo los scopes de apps permitidas ('*' = todas). */
/** Saca los scopes de las apps cortadas (Próximamente o Apps del workspace). */
export function scopesWithoutApps(scopes: readonly ApiScope[], blocked: readonly string[]): ApiScope[] {
  if (!blocked.length) return [...scopes];
  return scopes.filter((s) => !blocked.includes(SCOPE_APP[s.split(':')[0]] ?? ''));
}

export function scopesForApps(scopes: readonly ApiScope[], apps: '*' | readonly string[]): ApiScope[] {
  if (apps === '*') return [...scopes];
  return scopes.filter((s) => apps.includes(SCOPE_APP[s.split(':')[0]] ?? ''));
}
