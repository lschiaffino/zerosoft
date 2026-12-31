/**
 * Íconos de la bandeja estilo WhatsApp Web (trazos propios, sin marcas).
 * Todos decorativos salvo que se pase `label`.
 */
import type { ReactNode, SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number; label?: string };

function Svg({ size = 20, label, children, ...rest }: P & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      {...rest}
    >
      {children}
    </svg>
  );
}

/** Tilde de entrega: uno (enviado), dos grises (entregado), dos azules (leído), reloj (enviando), alerta (falló). */
export function Ticks({ status, label }: { status: string; label: string }) {
  if (status === 'failed') {
    return (
      <span className="wa-ticks is-failed" title={label}>
        <Svg size={15} strokeWidth={2.2}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7.5v5.5M12 16.5v.01" />
        </Svg>
        <span className="wa-sr">{label}</span>
      </span>
    );
  }
  // Saliendo, o esperando la red (en cola sin conexión): el reloj, como WhatsApp.
  if (status === 'pending' || status === 'queued') {
    return (
      <span className={`wa-ticks${status === 'queued' ? ' is-queued' : ''}`} title={label}>
        <Svg size={14} strokeWidth={2}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 2" />
        </Svg>
        <span className="wa-sr">{label}</span>
      </span>
    );
  }
  const double = status === 'delivered' || status === 'read';
  return (
    <span className={`wa-ticks${status === 'read' ? ' is-read' : ''}`} title={label}>
      <svg width={double ? 18 : 14} height="12" viewBox={double ? '0 0 18 12' : '0 0 14 12'} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {double ? (
          <>
            <path d="M1.5 6.5 4.8 9.8 11.5 2.2" />
            <path d="M7.4 9.4l.4.4 6.7-7.6" />
          </>
        ) : (
          <path d="M2 6.5 5.3 9.8 12 2.2" />
        )}
      </svg>
      <span className="wa-sr">{label}</span>
    </span>
  );
}

export const Chevron = (p: P) => (
  <Svg strokeWidth={2.2} {...p}>
    <path d="m7 10 5 5 5-5" />
  </Svg>
);
/** Eslabón: el pie de la vista previa de un link. */
export const LinkIcon = (p: P) => (
  <Svg strokeWidth={2.1} {...p}>
    <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4l-1.1 1.1" />
    <path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.1-1.1" />
  </Svg>
);
export const Smiley = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M8.5 14.5c.9 1.3 2.1 2 3.5 2s2.6-.7 3.5-2" />
    <path d="M9 9.8v.01M15 9.8v.01" strokeWidth={2.6} />
  </Svg>
);
/** Carita con un "+" (agregar una reacción), como el botón del cuadro de reacciones de WhatsApp. */
export const SmileyPlus = (p: P) => (
  <Svg {...p}>
    <path d="M20.6 10.3A9 9 0 1 1 13.7 3.2" />
    <path d="M7.8 14.2c.9 1.3 2.2 2 3.7 2s2.8-.7 3.7-2" />
    <path d="M8.6 9.6v.01M14.4 9.6v.01" strokeWidth={2.6} />
    <path d="M19 2.5v6M16 5.5h6" />
  </Svg>
);
export const Plus = (p: P) => (
  <Svg strokeWidth={2} {...p}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);
export const Mic = (p: P) => (
  <Svg {...p}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
  </Svg>
);
export const SendIcon = (p: P) => (
  <svg width={p.size ?? 22} height={p.size ?? 22} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12 2-12 2z" />
  </svg>
);
export const Search = (p: P) => (
  <Svg {...p}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4 4" />
  </Svg>
);
export const PinIcon = (p: P) => (
  <Svg {...p}>
    <path d="M9 4h6l-1 6 4 4H6l4-4zM12 14v7" />
  </Svg>
);
/** Favoritos (la lista de WhatsApp): un corazón de trazo. */
export const HeartIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
  </Svg>
);
/** VIP: una corona de trazo. */
export const VipIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 18h16M5 15 4 7l5 4 3-6 3 6 5-4-1 8z" />
  </Svg>
);
/** Reportado: una banderita, como la de WhatsApp. */
export const FlagIcon = (p: P) => (
  <Svg {...p}>
    <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
  </Svg>
);
export const MuteIcon = (p: P) => (
  <Svg {...p}>
    <path d="M11 5 6.5 9H3.5v6h3l4.5 4z" />
    <path d="m16 9.5 5 5M21 9.5l-5 5" />
  </Svg>
);
export const DocIcon = (p: P) => (
  <Svg {...p}>
    <path d="M6.5 3h7.5l4.5 4.5V21h-12z" />
    <path d="M14 3v4.5h4.5" />
  </Svg>
);
export const PhotoIcon = (p: P) => (
  <Svg {...p}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="m20.5 16-5-5-8.5 8.5" />
  </Svg>
);
export const PollIcon = (p: P) => (
  <Svg {...p}>
    <path d="M5 20V10M12 20V4M19 20v-7" />
  </Svg>
);
export const ClockIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Svg>
);
/** Calendario con un tilde: "Compartir disponibilidad". */
export const CalendarIcon = (p: P) => (
  <Svg {...p}>
    <rect x="3.5" y="5" width="17" height="15" rx="2" />
    <path d="M3.5 9.5h17M8 3v4M16 3v4" />
  </Svg>
);
export const CalendarCheck = (p: P) => (
  <Svg {...p}>
    <rect x="3.5" y="5" width="17" height="15" rx="2" />
    <path d="M3.5 9.5h17M8 3v4M16 3v4M9 15l2 2 4-4" />
  </Svg>
);
export const Play = (p: P) => (
  <svg width={p.size ?? 22} height={p.size ?? 22} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M8 5.5v13l10.5-6.5z" />
  </svg>
);
export const Pause = (p: P) => (
  <svg width={p.size ?? 22} height={p.size ?? 22} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />
  </svg>
);
export const Trash = (p: P) => (
  <Svg {...p}>
    <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13" />
  </Svg>
);
export const Close = (p: P) => (
  <Svg strokeWidth={2.1} {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Svg>
);
export const Download = (p: P) => (
  <Svg {...p}>
    <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />
  </Svg>
);
/** Imagen en imagen: una pantalla con una ventanita en la esquina de abajo a la derecha. */
export const Pip = (p: P) => (
  <Svg {...p}>
    <rect x="3" y="5" width="18" height="14" rx="1.5" />
    <rect x="12" y="12" width="6.5" height="4.5" rx="0.8" fill="currentColor" stroke="none" />
  </Svg>
);
export const Lock = (p: P) => (
  <Svg strokeWidth={2.1} {...p}>
    <rect x="5" y="11" width="14" height="10" rx="1.5" />
    <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
  </Svg>
);
export const Ban = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="m6 6 12 12" />
  </Svg>
);
/** Salir del grupo: la puerta con la flecha hacia afuera. */
export const ExitIcon = (p: P) => (
  <Svg {...p}>
    <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9" />
  </Svg>
);
export const Forwarded = (p: P) => (
  <Svg {...p}>
    <path d="M14 5l6 6-6 6M20 11H10a6 6 0 0 0-6 6v1" />
  </Svg>
);
/** Flecha curva a la izquierda: responder (el menú de un mensaje). */
export const ReplyIcon = (p: P) => (
  <Svg {...p}>
    <path d="M10 5 4 11l6 6M4 11h10a6 6 0 0 1 6 6v1" />
  </Svg>
);
export const MapPin = (p: P) => (
  <Svg {...p}>
    <path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" />
    <circle cx="12" cy="10" r="2.3" />
  </Svg>
);
export const Person = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="8.5" r="3.8" />
    <path d="M4.5 20.5c1-3.8 4-5.8 7.5-5.8s6.5 2 7.5 5.8" />
  </Svg>
);
export const GroupIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="9" cy="8" r="3" />
    <circle cx="17" cy="9" r="2.5" />
    <path d="M3 19c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5M15 15c2.6 0 4.6 1.2 5.5 3.5" />
  </Svg>
);
export const ArrowDown = (p: P) => (
  <Svg strokeWidth={2.2} {...p}>
    <path d="M12 5v14M6 13l6 6 6-6" />
  </Svg>
);
export const Sparkle = (p: P) => (
  <Svg {...p}>
    <path d="M12 3.5l1.8 4.7 4.7 1.8-4.7 1.8L12 16.5l-1.8-4.7L5.5 10l4.7-1.8z" />
    <path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />
  </Svg>
);
export const Note = (p: P) => (
  <Svg {...p}>
    <path d="M5 4h14v11l-5 5H5z" />
    <path d="M14 20v-5h5" />
  </Svg>
);
export const Bell = (p: P) => (
  <Svg {...p}>
    <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" />
    <path d="M10 21h4" />
  </Svg>
);
export const FolderIcon = (p: P) => (
  <Svg {...p}>
    <path d="M3.5 6.5a1 1 0 0 1 1-1h5l2 2.5h8a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z" />
  </Svg>
);
export const Ticket = (p: P) => (
  <Svg {...p}>
    <path d="M4 7.5h16v3a1.5 1.5 0 0 0 0 3v3H4v-3a1.5 1.5 0 0 0 0-3z" />
    <path d="M14 7.5v9" strokeDasharray="1.5 2" />
  </Svg>
);
export const ViewOnce = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" strokeDasharray="3 2.5" />
    <path d="M10.5 9.5 12 8.5V15.5" />
  </Svg>
);
export const Retry = (p: P) => (
  <Svg {...p}>
    <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4" />
  </Svg>
);
export const CameraIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 8h3.5L9 5.5h6L16.5 8H20v11H4z" />
    <circle cx="12" cy="13" r="3.4" />
  </Svg>
);
/** Videollamada (el link de la llamada de un evento de WhatsApp). */
export const VideoCallIcon = (p: P) => (
  <Svg {...p}>
    <rect x="3" y="6.5" width="12.5" height="11" rx="2" />
    <path d="M15.5 10.5 21 7.5v9l-5.5-3" />
  </Svg>
);
export const MusicIcon = (p: P) => (
  <Svg {...p}>
    <path d="M9 18V5.5l10-2V16" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="16.5" cy="16" r="2.5" />
  </Svg>
);
export const CheckIcon = (p: P) => (
  <Svg strokeWidth={2.4} {...p}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Svg>
);
export const PencilIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4" />
  </Svg>
);
export const UserPlus = (p: P) => (
  <Svg {...p}>
    <circle cx="10" cy="8.5" r="3.6" />
    <path d="M3.5 20c.9-3.5 3.6-5.3 6.5-5.3 1.6 0 3.1.5 4.3 1.5M18.5 13v6M15.5 16h6" />
  </Svg>
);
export const CheckCircle = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="m8.3 12.3 2.5 2.5 5-5.3" />
  </Svg>
);
export const FilterIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 6h16M7 12h10M10 18h4" />
  </Svg>
);
export const Panel = (p: P) => (
  <Svg {...p}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="1.5" />
    <path d="M15 4.5v15" />
  </Svg>
);
/** Visualización de los chats (tres reguladores). */
export const DisplayIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="12" r="2" />
    <circle cx="17" cy="17" r="2" />
  </Svg>
);
export const ArchiveIcon = (p: P) => (
  <Svg {...p}>
    <rect x="3.5" y="4.5" width="17" height="4" rx="1" />
    <path d="M5 8.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5M10 12.5h4" />
  </Svg>
);
export const ArrowLeft = (p: P) => (
  <Svg strokeWidth={2} {...p}>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Svg>
);

/* Íconos de línea para los menús (⋯ del chat y clic derecho), como los de WhatsApp. */
export const InfoIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8h.01" />
  </Svg>
);
export const TranslateIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 6h9M8.5 4v2M6 6c.8 3.4 3 6 6 7.5M11 6c-.8 3.4-3 6-6 7.5" />
    <path d="m13 20 4-9 4 9M14.4 17h5.2" />
  </Svg>
);
/** Etiqueta: una etiqueta colgante (el comando /label). */
export const LabelIcon = (p: P) => (
  <Svg {...p}>
    <path d="M3.5 12.1V5a1.5 1.5 0 0 1 1.5-1.5h7.1l8.4 8.4a1.5 1.5 0 0 1 0 2.1l-6.5 6.5a1.5 1.5 0 0 1-2.1 0z" />
    <circle cx="8" cy="8" r="1.3" />
  </Svg>
);
export const UnreadIcon = (p: P) => (
  <Svg {...p}>
    <path d="M20 12.5V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h8" />
    <circle cx="19" cy="6" r="2.5" />
  </Svg>
);
export const ReadIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
    <path d="m8.5 12 2.5 2.5 4.5-5" />
  </Svg>
);
export const WindowIcon = (p: P) => (
  <Svg {...p}>
    <rect x="3.5" y="5" width="13" height="11" rx="2" />
    <path d="M8 19h10.5a2 2 0 0 0 2-2V9" />
  </Svg>
);
export const MoreLinesIcon = (p: P) => (
  <Svg {...p}>
    <path d="M5 7h14M5 12h14M5 17h9" />
  </Svg>
);
/** Globo de chat: "Mensaje" en la ficha de un contacto. */
export const ChatIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 18.5 5.3 15A7.5 7.5 0 1 1 9 18.6z" />
  </Svg>
);
/** Estrella: mensajes destacados. */
export const StarIcon = (p: P) => (
  <Svg {...p}>
    <path d="m12 4 2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.6-4.8 2.6.9-5.4-3.9-3.8 5.4-.8z" />
  </Svg>
);
/** Flecha a la derecha: una fila que abre otra vista. */
export const ChevronRight = (p: P) => (
  <Svg strokeWidth={2.2} {...p}>
    <path d="m10 7 5 5-5 5" />
  </Svg>
);
export const CopyIcon = (p: P) => (
  <Svg {...p}>
    <rect x="8.5" y="8.5" width="11" height="11" rx="1.5" />
    <path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />
  </Svg>
);

/** Maletín: el CRM (contacto, empresa y negocios vinculados) en el panel del chat. */
export const BriefcaseIcon = (p: P) => (
  <Svg {...p}>
    <rect x="3" y="7" width="18" height="13" rx="2" />
    <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" />
  </Svg>
);
/** Avisos del chat (lib/wa-group-events.ts, noticeIcon): mensajes temporales. */
export const TimerIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="13" r="7.5" />
    <path d="M12 9.5V13l2.2 1.6M9.5 2.8h5" />
  </Svg>
);
/** Código de seguridad: el escudo. */
export const ShieldIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 3.2 5 6v5.4c0 4.3 2.9 7.6 7 9.4 4.1-1.8 7-5.1 7-9.4V6l-7-2.8Z" />
    <path d="m9.2 12.2 2 2 3.8-4" />
  </Svg>
);
/** Admins: el escudo con la estrella. */
export const AdminIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 3.2 5 6v5.4c0 4.3 2.9 7.6 7 9.4 4.1-1.8 7-5.1 7-9.4V6l-7-2.8Z" />
    <path d="m12 8.6 1 2.1 2.3.3-1.7 1.6.4 2.3-2-1.1-2 1.1.4-2.3-1.7-1.6 2.3-.3 1-2.1Z" />
  </Svg>
);
/** Llamada perdida: el teléfono con la flecha que vuelve. */
export const PhoneMissedIcon = (p: P) => (
  <Svg {...p}>
    <path d="M20.5 16.6v2.6a1.7 1.7 0 0 1-1.9 1.7A16.9 16.9 0 0 1 3.1 5.4 1.7 1.7 0 0 1 4.8 3.5h2.6a1.7 1.7 0 0 1 1.7 1.5c.1.9.3 1.7.6 2.5a1.7 1.7 0 0 1-.4 1.8L8.2 10.4" />
    <path d="m15 3.5 5 5M20 3.5l-5 5" />
  </Svg>
);
export const UserMinusIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="10" cy="8.5" r="3.6" />
    <path d="M3.5 20c.9-3.5 3.6-5.3 6.5-5.3 1.6 0 3.1.5 4.3 1.5M15.5 16h6" />
  </Svg>
);
/** Ajustes del grupo: tres reguladores. */
export const SlidersIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="17" r="2" />
  </Svg>
);
/** Número cambiado: dos flechas que se cruzan. */
export const SwapIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 8h13l-3.5-3.5M20 16H7l3.5 3.5" />
  </Svg>
);
/** Mensaje guardado (no desaparece). */
export const BookmarkIcon = (p: P) => (
  <Svg {...p}>
    <path d="M7 3.5h10a1 1 0 0 1 1 1V21l-6-4-6 4V4.5a1 1 0 0 1 1-1Z" />
  </Svg>
);
