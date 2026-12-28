import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/session';
import { isAppSection, sectionTakesId } from '@/lib/app-sections';
import { getTask } from '@/lib/crew/core';
import { crewActorOf } from '@/lib/crew/http';

/**
 * Arriba de loading.tsx: una sección desconocida, o una tarea que no existe o que quien mira no puede ver, responde
 * 404 y no 200 (ver lib/app-sections.ts). Una tarea ajena privada se ve igual que una que no existe.
 */
export default async function Layout(props: { children: ReactNode; params: Promise<{ locale: string; zs?: string[] }> }) {
  const { locale, zs = [] } = await props.params;
  const [section, id, extra] = zs;
  if (extra || !isAppSection('crew', section) || !sectionTakesId('crew', section, id) || (section === 't' && !id)) notFound();
  const user = await requireUser(locale);
  if (section === 't' && !(await getTask(crewActorOf(user), id))) notFound();
  return props.children;
}
