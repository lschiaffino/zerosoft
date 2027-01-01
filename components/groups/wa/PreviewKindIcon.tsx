import type { ReactNode } from 'react';
import { CalendarIcon, CameraIcon, DocIcon, MapPin, Mic, MusicIcon, Person, PhotoIcon, PollIcon, Smiley } from './icons';
import type { PreviewKind } from './preview-kind';

/** El ícono de cada tipo en la fila de la lista, el mismo en Lines y en Inbox. */
export const PREVIEW_KIND_ICON: Record<Exclude<PreviewKind, ''>, (p: { size?: number }) => ReactNode> = {
  image: PhotoIcon,
  video: CameraIcon,
  videoNote: CameraIcon,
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
