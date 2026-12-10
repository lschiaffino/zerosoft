'use client';

import { useState, type ReactNode } from 'react';
import { CalendarIcon, CameraIcon, DocIcon, MapPin, Mic, MusicIcon, Person, PhotoIcon, PollIcon, Smiley } from './icons';
import type { QuoteKind } from '@/lib/wa-quote';

const ICON: Record<Exclude<QuoteKind, ''>, (p: { size?: number }) => ReactNode> = {
  image: PhotoIcon,
  video: CameraIcon,
  gif: CameraIcon,
  voice: Mic,
  audio: MusicIcon,
  document: DocIcon,
  sticker: Smiley,
  location: MapPin,
  contact: Person,
  poll: PollIcon,
  event: CalendarIcon,
};

/** El ícono de lo que es el mensaje citado, antes de su texto (como la lista de chats). */
export function QuoteKindIcon({ kind }: { kind: QuoteKind }) {
  const Icon = kind ? ICON[kind] : null;
  if (!Icon) return null;
  return (
    <span className="wa-quote-kind" data-kind={kind} data-testid="wa-quote-kind">
      <Icon size={15} />
    </span>
  );
}

/** La miniatura de la foto, el video o el sticker citado, a la derecha de la cita. Si no carga, no se ve. */
export function QuoteThumb({ src }: { src: string }) {
  const [failed, setFailed] = useState('');
  if (!src || failed === src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="wa-quote-thumb" src={src} alt="" loading="lazy" draggable={false} onError={() => setFailed(src)} data-testid="wa-quote-thumb" />
  );
}
