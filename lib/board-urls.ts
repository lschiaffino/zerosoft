import { primaryFeedbackHost } from './host-rewrite';
import { boardItemPath, boardPath } from './board-paths';

/**
 * URLs absolutas del board (emails, OG, canonical, sitemap). Solo cuando
 * FEEDBACK_HOST está configurado el board usa su subdominio; si no, vive en
 * <sitio>/<locale>/feedback-board. No se infiere del host del sitio: un
 * subdominio sin registro DNS deja canonical, hreflang, sitemap y links de
 * emails apuntando a un host que no existe (pasó con feedback.zerosoft.ai).
 * El middleware igual atiende el subdominio por defecto si algún día resuelve.
 */

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000').replace(/\/$/, '');
}

/** Donde se hace el login (NEXTAUTH_URL): la cookie de sesión nace ahí. */
export function authBaseUrl(): string {
  return (process.env.NEXTAUTH_URL || siteUrl()).replace(/\/$/, '');
}

export function boardUsesSubdomain(): boolean {
  return Boolean(process.env.FEEDBACK_HOST?.trim());
}

function boardOrigin(): string {
  return boardUsesSubdomain() ? `https://${primaryFeedbackHost()}` : siteUrl();
}

export function absoluteBoardUrl(locale: string, path = ''): string {
  return `${boardOrigin()}${boardPath(locale, boardUsesSubdomain(), path)}`;
}

export function absoluteItemUrl(locale: string, id: string, title: string): string {
  return `${boardOrigin()}${boardItemPath(locale, boardUsesSubdomain(), id, title)}`;
}
