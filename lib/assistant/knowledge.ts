/**
 * Lo que el asistente sabe del producto: qué apps hay, qué ajustes y
 * funciones tiene cada una y desde qué herramientas se puede migrar. No es
 * una lista a mano: sale de las mismas fuentes que pinta la interfaz.
 *
 * - Los ajustes: el registro de la búsqueda de Ajustes (lib/settings-registry.ts),
 *   con los textos de cada página en los tres idiomas y sus párrafos `more`.
 * - Las apps: lib/products.ts, su descripción de messages/<locale>/pages.json
 *   y la herramienta que reemplazan (RIVALS).
 * - Las migraciones: SOURCE_TOOLS del onboarding (la herramienta de origen y
 *   su importador).
 *
 * La búsqueda es la de Ajustes (tolera errores de tipeo: "persikope",
 * "periscope" y "periskop" encuentran Periskope) con una vuelta más por
 * palabra cuando la frase entera no encuentra nada ("cómo migro de persikope").
 *
 * Privacidad: el índice es el de la persona (rol y apps del workspace); una
 * app que no puede usar no aparece, ni sus ajustes ni sus migraciones.
 */
import { RIVALS } from '@/components/site/catalog';
import { SOURCE_TOOLS } from '../onboarding-shared';
import { PRODUCT_CONFIG, PRODUCT_KEYS, appFromPath, type ProductKey } from '../products';
import type { SessionUser } from '../session';
import type { SettingDef, SettingsLocale } from '../settings-registry';
import { plainMessage, rawMessage, type MessagesByLocale } from '../settings-search-index';
import { fold, searchSettings, settingHref, words, type SettingsSearchHit, type SettingsSearchItem } from '../settings-search';
import { settingsSearchSource } from '../settings-search-server';
import { userCanUseApp } from '../workspace';

/** Lo que vuelve al modelo por cada resultado. */
export interface FeatureHit {
  title: string;
  /** Dónde está: "Lines › Settings › Move from Periskope". */
  where: string;
  /** Ruta de la app con el idioma (/es/app/lines/settings?tab=migrate), para un link Markdown. */
  href: string;
  about?: string;
  /** Más de la página: qué trae, cómo funciona, límites. */
  details?: string;
}

type Item = SettingsSearchItem & { details?: string };

function terms(title: string, kw: string, desc: string, crumbs: string[]): SettingsSearchItem['terms'] {
  return { title: fold(title), titleOther: [], kw: fold(kw), kwOther: '', desc: fold(desc), crumbs: fold(crumbs.join(' ')) };
}

const MIGRATE_WORDS = 'import, migrate, move from, switch from, importar, migrar, pasar de, importação, migração';

/**
 * Entradas que no son ajustes: cada app que la persona puede usar (con la
 * herramienta que reemplaza) y cada migración desde otra herramienta.
 */
export function extraKnowledge(
  canUse: (app: ProductKey) => boolean,
  appAbout: (app: ProductKey) => string = () => '',
): Item[] {
  const out: Item[] = [];
  const rivals = RIVALS as Partial<Record<string, string>>;
  for (const key of PRODUCT_KEYS) {
    if (!canUse(key)) continue;
    const name = PRODUCT_CONFIG[key].name;
    const rival = rivals[key] ?? '';
    const about = [appAbout(key), rival ? `Replaces ${rival}.` : ''].filter(Boolean).join(' ');
    out.push({
      id: `app-${key}`,
      href: PRODUCT_CONFIG[key].launch,
      anchor: null,
      title: name,
      desc: about || undefined,
      crumbs: [name],
      area: key,
      areaLabel: name,
      product: key,
      terms: terms(name, `${key}, ${rival.replace(/·/g, ',')}`, about, [name]),
    });
  }
  for (const [key, tool] of Object.entries(SOURCE_TOOLS)) {
    if (!tool.importHref || !canUse(tool.app)) continue;
    const app = PRODUCT_CONFIG[tool.app].name;
    const title = `${tool.name} → ${app}`;
    out.push({
      id: `migrate-${key}`,
      href: tool.importHref,
      anchor: null,
      title,
      desc: `Move from ${tool.name} to ${app}: this page imports your ${tool.name} data.`,
      crumbs: [app],
      area: tool.app,
      areaLabel: app,
      product: tool.app,
      terms: terms(title, `${tool.name}, ${MIGRATE_WORDS}`, '', [app]),
    });
  }
  return out;
}

/** Los párrafos `more` de un ajuste, en el idioma de la persona. */
export function detailsOf(def: SettingDef | undefined, messages: MessagesByLocale, locale: SettingsLocale): string | undefined {
  if (!def?.more?.length) return undefined;
  const parts = def.more.map((ref) => rawMessage(messages[locale], ref)).filter((t): t is string => Boolean(t)).map((t) => plainMessage(t));
  return parts.length ? parts.join(' ') : undefined;
}

/**
 * La búsqueda: la frase entera como en ⌘K y, si no encuentra nada, palabra
 * por palabra (desde 3 letras), sumando lo que encuentra cada una.
 */
export function searchFeatures<T extends SettingsSearchItem>(items: T[], query: string, limit = 8): Array<SettingsSearchHit & { item: T }> {
  const full = searchSettings(items, query, limit) as Array<SettingsSearchHit & { item: T }>;
  if (full.length) return full;
  const tokens = [...new Set(words(query).filter((t) => t.length >= 3))];
  const scores = new Map<T, number>();
  for (const token of tokens) for (const h of searchSettings(items, token, items.length)) scores.set(h.item as T, (scores.get(h.item as T) ?? 0) + h.score);
  return [...scores]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([item, score]) => ({ item, score }));
}

/** El link con el idioma de la persona, como los demás links del asistente. */
export function localeHref(locale: string, href: string, anchor: string | null = null): string {
  const loc = ['en', 'es', 'pt'].includes(locale) ? locale : 'en';
  return `/${loc}${settingHref(href, anchor)}`;
}

export function toHit(item: Item, locale: string): FeatureHit {
  const where = item.crumbs[item.crumbs.length - 1] === item.title ? item.crumbs : [...item.crumbs, item.title];
  return {
    title: item.title,
    where: where.join(' › '),
    href: localeHref(locale, item.href, item.anchor),
    ...(item.desc ? { about: item.desc } : {}),
    ...(item.details ? { details: item.details.slice(0, 1500) } : {}),
  };
}

let pagesCache: Partial<Record<SettingsLocale, Promise<Record<string, unknown>>>> = {};

/** Descripción de cada app (messages/<locale>/pages.json › products.<app>.meta.description). */
async function appAbout(locale: SettingsLocale): Promise<(app: ProductKey) => string> {
  const cached = (pagesCache[locale] ??= import(`../../messages/${locale}/pages.json`).then((m) => m.default as Record<string, unknown>).catch(() => ({})));
  const pages = await cached;
  return (app) => rawMessage({ pages }, `pages:products.${app}.meta.description`) ?? '';
}

/** Solo para tests: vacía el caché de descripciones. */
export function resetKnowledgeCache(): void {
  pagesCache = {};
}

/** Todo lo que la persona puede encontrar (ajustes, apps, migraciones), en su idioma. */
export async function knowledgeIndex(user: SessionUser, locale: string): Promise<Item[]> {
  const src = await settingsSearchSource(user, locale);
  const byId = new Map(src.defs.map((d) => [d.id, d]));
  const settings: Item[] = src.items.map((i) => {
    const details = detailsOf(byId.get(i.id), src.messages, src.locale);
    return details ? { ...i, details } : i;
  });
  const about = await appAbout(src.locale);
  return [...settings, ...extraKnowledge((app) => userCanUseApp(user, app), about)];
}

export async function findFeatures(user: SessionUser, locale: string, query: string, limit = 8): Promise<FeatureHit[]> {
  return searchFeatures(await knowledgeIndex(user, locale), query, limit).map((h) => toHit(h.item, locale));
}

/**
 * Para las instrucciones: los ajustes de la app (o de Ajustes de la
 * plataforma) donde está la persona, con su link. Así "esto" o "qué hay acá"
 * se contesta con lo que ve en la nav.
 */
export function pageSettingsText(items: SettingsSearchItem[], path: string | undefined | null, locale: string, max = 40): string {
  if (!path) return '';
  const clean = path.replace(/^\/(en|es|pt)(?=\/)/, '').split(/[?#]/)[0];
  const platform = clean.startsWith('/app/settings');
  const app = platform ? null : appFromPath(clean);
  if (!platform && !app) return '';
  const area = platform ? 'platform' : app;
  // Primero las páginas enteras (las pestañas de la nav), después los ajustes puntuales.
  const mine = items.filter((i) => i.area === area && !i.id.startsWith('product-') && !i.id.startsWith('app-') && !i.id.startsWith('migrate-'));
  const ordered = [...mine.filter((i) => !i.anchor), ...mine.filter((i) => i.anchor)].slice(0, max);
  if (!ordered.length) return '';
  const label = platform ? 'the platform settings' : `${PRODUCT_CONFIG[app as ProductKey].name} settings`;
  return `Sections and settings of ${label} that this person can open (title → link): ${ordered.map((i) => `${i.title} → ${localeHref(locale, i.href, i.anchor)}`).join('; ')}.`;
}

export async function pageSettingsLine(user: SessionUser, locale: string, path: string | undefined | null): Promise<string> {
  if (!path) return '';
  return pageSettingsText((await settingsSearchSource(user, locale)).items, path, locale);
}
