import { isE2eTestEnv } from './e2e-env';

/**
 * Espacio personal: el workspace propio de una persona cuando no hay nadie más
 * adentro (o el "Personal" de un owner de antes de 128). Quien además es parte
 * de un workspace de equipo se confundía entre los dos (líneas y chats que
 * "faltaban" porque estaban en el otro), así que por ahora se oculta.
 *
 * Con PERSONAL_SPACE_ENABLED apagado (el default):
 * - quien es parte de al menos un workspace (no guest) no ve su espacio personal
 *   en ningún switcher ni pantalla de conexión, y la sesión del navegador cae en
 *   su workspace (el último que usó, si no el primero) en vez del personal;
 * - quien no es parte de ninguno sigue igual: su único espacio es el propio.
 *
 * Nada se borra ni se mueve: lo que quedó en el espacio personal sigue ahí y
 * vuelve a verse con PERSONAL_SPACE_ENABLED=1. Las API keys y las conexiones
 * del MCP fijadas a ese espacio siguen andando (su workspace sale de la
 * credencial, no de la sesión).
 */
export function personalSpaceEnabledByEnv(): boolean {
  const v = process.env.PERSONAL_SPACE_ENABLED?.trim().toLowerCase();
  return v === '1' || v === 'true';
}

/** Solo en e2e (lib/e2e-env.ts): `on` u `off` pisan el env para esa sesión del navegador. */
export const PERSONAL_SPACE_E2E_COOKIE = 'zs_e2e_personal_space';

/** ¿Se muestra el espacio personal a quien también es parte de un workspace? */
export async function personalSpaceEnabled(): Promise<boolean> {
  if (isE2eTestEnv()) {
    try {
      const { cookies } = await import('next/headers');
      const v = (await cookies()).get(PERSONAL_SPACE_E2E_COOKIE)?.value;
      if (v === 'on') return true;
      if (v === 'off') return false;
    } catch {
      /* fuera de una request (tests, scripts) */
    }
  }
  return personalSpaceEnabledByEnv();
}
