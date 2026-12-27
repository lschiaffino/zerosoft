'use client';

import { useTransition } from 'react';
import { usePathname, useRouter } from '@/i18n/navigation';

/**
 * Espacio de ventas: de quién es el día que se mira. Elegir otra persona cambia
 * `?owner=` (quien mira vuelve a la URL sin el parámetro).
 */
export default function WorkspaceOwnerPicker({
  label,
  value,
  options,
  self,
}: {
  label: string;
  value: string;
  options: Array<{ id: string; label: string }>;
  /** Quien mira: su día va sin `?owner=`. */
  self: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  return (
    <label className="ui-field crm-ws-owner">
      <span className="label">{label}</span>
      <select
        className="select"
        value={value}
        aria-busy={pending || undefined}
        data-testid="crm-ws-owner"
        onChange={(e) => {
          const owner = e.target.value;
          start(() => router.push(owner === self ? pathname : `${pathname}?${new URLSearchParams({ owner }).toString()}`));
        }}
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
