'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import Avatar from './Avatar';
import { groupEventMessage, noticeIcon, personLabel, type WaGroupEvent, type WaNoticeIcon } from '@/lib/wa-group-events';
import {
  AdminIcon,
  Ban,
  BookmarkIcon,
  BriefcaseIcon,
  ExitIcon,
  GroupIcon,
  LinkIcon,
  Lock,
  PencilIcon,
  PhoneMissedIcon,
  PhotoIcon,
  PinIcon,
  ShieldIcon,
  SlidersIcon,
  SwapIcon,
  TimerIcon,
  UserMinusIcon,
  UserPlus,
  VideoCallIcon,
} from './icons';
import { formatPhone } from '@/components/inbox/wa/util';

/** Texto de un aviso del grupo ("Ana te agregó", "Saliste"), en el idioma de la pantalla (Inbox y Lines). */
export function useGroupEventText(): (e: WaGroupEvent) => string {
  const t = useTranslations('groups.wa.events');
  return (e) => {
    const { key, values } = groupEventMessage(e, (p) => personLabel(p, t('someone'), formatPhone));
    return t(key, values);
  };
}

const NOTICE_ICONS: Record<WaNoticeIcon, (p: { size?: number }) => ReactNode> = {
  group: GroupIcon,
  add: UserPlus,
  remove: UserMinusIcon,
  exit: ExitIcon,
  admin: AdminIcon,
  edit: PencilIcon,
  photo: PhotoIcon,
  settings: SlidersIcon,
  link: LinkIcon,
  timer: TimerIcon,
  security: ShieldIcon,
  number: SwapIcon,
  lock: Lock,
  call: PhoneMissedIcon,
  video: VideoCallIcon,
  business: BriefcaseIcon,
  pin: PinIcon,
  keep: BookmarkIcon,
  ban: Ban,
};

/**
 * Un aviso de WhatsApp en el chat (Inbox y Lines), como en WhatsApp Web: centrado, chico, con su ícono, sin burbuja
 * ni menú (no se responde, no se reenvía, no cuenta como no leído). `action`: lo que se puede hacer desde acá
 * ("Cambiar duración" en los mensajes temporales de un grupo), solo si la app lo hace de verdad.
 */
export function GroupEventLine({ e, id, action }: { e: WaGroupEvent; id: string; action?: { label: string; onSelect: () => void } }) {
  const text = useGroupEventText();
  const kind = noticeIcon(e);
  const Icon = NOTICE_ICONS[kind];
  return (
    <p className={`gr-system wa-sys-event is-${kind}`} id={`m-${id}`} data-testid="wa-group-event" data-kind={e.t}>
      <span className="wa-sys-icon" aria-hidden="true">
        <Icon size={14} />
      </span>
      <span className="wa-sys-text">
        {text(e)}
        {action && (
          <>
            {' '}
            <button type="button" className="wa-sys-action" onClick={action.onSelect} data-testid="wa-sys-action">
              {action.label}
            </button>
          </>
        )}
      </span>
    </p>
  );
}

export interface NewGroupAction {
  key: string;
  label: string;
  icon: ReactNode;
  onSelect: () => void;
}

/**
 * Un grupo sin mensajes todavía: quién lo creó, "Grupo · N miembros" y lo que
 * se puede hacer desde acá (solo acciones que funcionan en cada app).
 */
export function NewGroupCard({
  name,
  avatar,
  seed,
  created,
  members,
  actions,
}: {
  name: string;
  avatar?: string;
  seed: string;
  /** El aviso de creación, si se guardó (de ahí sale "Creaste este grupo" o quién lo creó). */
  created: WaGroupEvent | null;
  members: number;
  actions: NewGroupAction[];
}) {
  const t = useTranslations('groups.wa.newGroup');
  const text = useGroupEventText();
  const who = created ? text({ ...created, subject: undefined }) : '';
  return (
    <section className="wa-newgroup" aria-label={t('label')} data-testid="new-group-card">
      <Avatar name={name} kind="group" src={avatar} seed={seed} size={56} />
      {who && <p className="wa-newgroup-who">{who}</p>}
      <p className="wa-newgroup-meta" data-testid="new-group-members" data-count={members}>{members > 0 ? t('members', { n: members }) : t('groupOnly')}</p>
      {actions.length > 0 && (
        <div className="wa-newgroup-actions">
          {actions.map((a) => (
            <button key={a.key} type="button" className="wa-newgroup-action" onClick={a.onSelect}>
              <span className="wa-newgroup-icon" aria-hidden="true">
                {a.icon}
              </span>
              <span>{a.label}</span>
            </button>
          ))}
        </div>
      )}
      <p className="wa-newgroup-hint">{t('hint')}</p>
    </section>
  );
}
