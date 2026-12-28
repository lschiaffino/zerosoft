import { redirect } from 'next/navigation';
import { comingSoonHref } from '@/lib/products';

/**
 * El navegador es una app de Mac: dentro de zerosoft no hay nada que abrir, solo
 * su lista de espera. Cualquier ruta de /app/browser lleva ahí, también la sección
 * 'settings' que lista Ajustes › Apps: todavía no hay nada que configurar.
 */
export default async function BrowserAppPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  redirect(`/${locale}${comingSoonHref('browser')}`);
}
