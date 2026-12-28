import { signOut } from 'next-auth/react';

/**
 * Cerrar sesión. Si la sesión entró por el SSO SAML de un workspace que tiene single logout,
 * el servidor la cierra y devuelve la URL del IdP (con el LogoutRequest firmado): se sale también
 * del IdP y el IdP vuelve a la pantalla de entrar. Si no (u otro error), la salida de siempre.
 */
export async function signOutWithSso(callbackUrl: string): Promise<void> {
  let idpUrl: string | null = null;
  try {
    const locale = (typeof document !== 'undefined' && document.documentElement.lang.slice(0, 2)) || 'en';
    const res = await fetch(`/api/sso/saml/logout?locale=${encodeURIComponent(locale)}`, { method: 'POST' });
    if (res.ok) {
      const body = (await res.json()) as { url?: unknown };
      if (typeof body.url === 'string' && /^https?:\/\//.test(body.url)) idpUrl = body.url;
    }
  } catch {
    idpUrl = null;
  }
  if (!idpUrl) {
    await signOut({ callbackUrl });
    return;
  }
  await signOut({ redirect: false });
  window.location.assign(idpUrl);
}
