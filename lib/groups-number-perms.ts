/**
 * Lines: quién conecta y administra cada línea (número de WhatsApp).
 *
 * - Owner y admins: todas las líneas del workspace, como siempre.
 * - Un member con la capacidad `lines.numbers.manage` (lib/capabilities.ts):
 *   agrega líneas nuevas y administra solo las suyas (las que tiene como
 *   dueño): conectar con QR, reconectar, renombrar, credenciales, traer
 *   grupos, importar historial, desconectar, borrar y con quién la comparte.
 *   Cambiar el dueño de una línea sigue siendo de admins.
 * - Una línea nueva nace a nombre de quien la agrega, admins incluidos. La que
 *   agrega un member además nace privada ('restricted'): la ven él y los
 *   admins, y nadie más hasta que la comparta. La de un admin nace abierta.
 * - Un member con `lines.admin` (admin de Lines): agrega líneas y administra
 *   todas las que ve (no las que no le compartieron). En las ajenas, sin el QR,
 *   el webhook ni las credenciales (`fullNumberControl`). Cambiar el dueño o el
 *   grupo de una línea sigue siendo de admins del workspace.
 * - Que te compartan una línea te deja ver sus chats; no te deja administrarla.
 * - La capacidad no da acceso de lectura: un member con ella sigue viendo
 *   solo las líneas que le dejan ver (groups-access.ts).
 *
 * La sesión trae el rol y las capacidades leídos de la base en cada pedido:
 * quitar la capacidad corta el acceso en el siguiente pedido.
 */
import { can } from './permissions';
import type { SessionUser } from './session';

export interface NumberManager {
  /** Persona real que actúa. */
  me: string;
  /** Owner o admin: administra todas. */
  isAdmin: boolean;
  /** Puede agregar líneas (admins, o members con la capacidad). */
  canAdd: boolean;
  /** Admin de Lines por capacidad: administra las líneas que ve. */
  linesAdmin: boolean;
}

export function numberManager(user: Pick<SessionUser, 'id' | 'role' | 'apps' | 'caps' | 'actingUser'>): NumberManager {
  const isAdmin = can(user, 'workspace.edit');
  const linesAdmin = !isAdmin && can(user, 'lines.admin');
  return { me: user.actingUser?.id ?? user.id, isAdmin, canAdd: isAdmin || linesAdmin || can(user, 'lines.numbers.manage'), linesAdmin };
}

/** ¿Administra esta línea? Admins, todas; un member con la capacidad, las que son suyas. */
export function canManageNumber(m: NumberManager, row: { owner_id?: string | null } | { ownerId?: string | null }): boolean {
  if (m.isAdmin) return true;
  // Solo se llega acá con una línea que la persona ve (numberGuard y la lista miran la visibilidad antes).
  if (m.linesAdmin) return true;
  if (!m.canAdd) return false;
  const owner = 'owner_id' in row ? row.owner_id : 'ownerId' in row ? row.ownerId : null;
  return Boolean(owner) && owner === m.me;
}

/**
 * ¿Control completo de la línea? Admins, o su dueño con permiso para conectar
 * números. Un admin de Lines en una línea ajena (que ve) le cambia el nombre y
 * el color y trae sus grupos; no ve su QR, su webhook, su servidor ni sus
 * credenciales, y no la vincula, desconecta, importa, comparte ni borra.
 */
export function fullNumberControl(m: NumberManager, row: { owner_id?: string | null }): boolean {
  if (m.isAdmin) return true;
  return m.canAdd && Boolean(row.owner_id) && row.owner_id === m.me;
}

/**
 * La lista con `canManage` y `fullControl` por línea, para la pantalla (que muestra solo lo que el servidor deja). Sin
 * control completo, sin los datos de conexión (servidor, sesión, ids de Meta): no son secretos, pero no hacen falta.
 */
export function withManage<T extends { ownerId: string | null; settings?: object }>(m: NumberManager, list: T[]): Array<T & { canManage: boolean; fullControl: boolean }> {
  return list.map((n) => {
    const canManage = canManageNumber(m, n);
    const fullControl = canManage && fullNumberControl(m, { owner_id: n.ownerId });
    return { ...n, ...(fullControl || !n.settings ? {} : { settings: {} }), canManage, fullControl };
  });
}
