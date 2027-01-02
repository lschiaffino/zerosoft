/**
 * Secciones de las apps en una sola ruta ([[...zs]]). Con ellas el layout del
 * catch-all responde un 404 de verdad: el notFound() de la página llega tarde
 * porque loading.tsx ya mandó los headers con status 200.
 */
export const APP_SECTIONS = {
  sign: ['new', 'envelopes', 'templates', 'settings'],
  send: ['new', 'documents', 'spaces', 'contacts', 'analytics', 'settings'],
  inbox: ['v', 'f', 'agents', 'analytics', 'contacts', 'status', 'shared', 'settings'],
  calls: ['call', 'upcoming', 'deals', 'ask', 'analytics', 'settings'],
  fleet: ['chats', 'prs', 'deploys', 'settings'],
  time: ['projects', 'approvals', 'reports', 'settings'],
  crew: ['t', 'tasks', 'settings'],
  relay: ['keys', 'playground', 'webhooks', 'logs', 'settings'],
  shop: ['orders', 'products', 'collections', 'inventory', 'customers', 'discounts', 'analytics', 'settings', 'returns', 'abandoned', 'reports', 'pages', 'purchase-orders'],
  books: ['invoices', 'credit-notes', 'bills', 'recurring', 'quotes', 'batch-payments', 'contacts', 'items', 'expenses', 'purchase-orders', 'banking', 'accounts', 'journal', 'fixed-assets', 'budgets', 'reports', 'settings'],
  people: ['me', 'u', 'org', 'time-off', 'onboarding', 'reviews', 'reports', 'settings', 'welcome'],
  hiring: ['jobs', 'candidates', 'reports', 'templates', 'settings'],
} as const;

/** People: /app/people/<id de la ficha> también es una ruta válida. */
const ID_PREFIX: Partial<Record<keyof typeof APP_SECTIONS, string>> = { people: 'emp_' };

export function isAppSection(app: keyof typeof APP_SECTIONS, section: string | undefined): boolean {
  if (section === undefined || (APP_SECTIONS[app] as readonly string[]).includes(section)) return true;
  const prefix = ID_PREFIX[app];
  return prefix !== undefined && section.startsWith(prefix);
}

/** Secciones de una sola pantalla: /app/sign/settings/x no existe. */
const NO_ID: Record<keyof typeof APP_SECTIONS, readonly string[]> = {
  sign: ['new', 'settings'],
  send: ['new', 'analytics', 'settings'],
  inbox: ['analytics', 'contacts', 'status', 'settings'],
  calls: ['upcoming', 'deals', 'ask', 'analytics', 'settings'],
  fleet: ['prs', 'deploys', 'settings'],
  time: ['approvals', 'reports', 'settings'],
  crew: ['tasks', 'settings'],
  relay: ['keys', 'playground', 'webhooks', 'logs', 'settings'],
  shop: ['inventory', 'analytics', 'settings', 'returns', 'abandoned', 'reports', 'purchase-orders'],
  books: ['accounts', 'settings'],
  people: ['org', 'time-off', 'reports', 'settings', 'welcome'],
  hiring: ['reports', 'templates', 'settings'],
};

export function sectionTakesId(app: keyof typeof APP_SECTIONS, section: string | undefined, id: string | undefined): boolean {
  return !id || !section || !NO_ID[app].includes(section);
}
