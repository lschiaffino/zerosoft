import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { canSeeChat, groupsViewer } from '@/lib/groups-access';
import { requireUser } from '@/lib/session';

/**
 * Arriba de loading.tsx: un chat que no existe (o que no se ve) responde 404 y no 200 (ver lib/app-sections.ts).
 * canSeeChat ya pide que el chat exista en el workspace: una sola consulta después de saber quién mira.
 */
export default async function Layout(props: { children: ReactNode; params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await props.params;
  const user = await requireUser(locale);
  if (!(await canSeeChat(await groupsViewer(user.id, user.actingUser?.id ?? user.id, user.role), id))) notFound();
  return props.children;
}
