import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { isAppSection, sectionTakesId } from '@/lib/app-sections';

/** Arriba de loading.tsx: una sección desconocida, o una pantalla única con algo más en la URL, responde 404 y no 200. */
export default async function Layout(props: { children: ReactNode; params: Promise<{ locale: string; zs?: string[] }> }) {
  const { zs = [] } = await props.params;
  const [section, id, extra] = zs;
  if (extra || !isAppSection('relay', section) || !sectionTakesId('relay', section, id)) notFound();
  return props.children;
}
