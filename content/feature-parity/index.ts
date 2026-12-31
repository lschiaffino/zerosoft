import type { ProductKey } from '@/lib/products';
import type { ProductParity } from './types';
import agents from './agents';
import board from './board';
import cal from './cal';
import chat from './chat';
import crm from './crm';
import docs from './docs';
import flow from './flow';
import link from './link';
import notes from './notes';
import groups from './groups';
import robots from './robots';
import track from './track';
import voice from './voice';
import rec from './rec';
import talk from './talk';
import design from './design';
import shop from './shop';
import pulse from './pulse';
import analytics from './analytics';
import social from './social';
import hiring from './hiring';
import people from './people';
import books from './books';
import sign from './sign';
import forms from './forms';
import send from './send';
import inbox from './inbox';
import calls from './calls';
import fleet from './fleet';
import time from './time';
import crew from './crew';
import relay from './relay';
import browser from './browser';

/**
 * Paridad de cada app contra su competidor principal. Al sumar o quitar una
 * capacidad, se actualiza el archivo del producto (status y lastReviewed) y
 * el porcentaje de la página cambia solo.
 */
export const PARITY: Record<ProductKey, ProductParity> = {
  crm,
  chat,
  groups,
  agents,
  flow,
  robots,
  track,
  link,
  docs,
  notes,
  cal,
  board,
  voice,
  rec,
  talk,
  design,
  shop,
  pulse,
  analytics,
  social,
  hiring,
  people,
  books,
  sign,
  forms,
  send,
  inbox,
  calls,
  fleet,
  time,
  crew,
  relay,
  browser,
};

export type { ProductParity, ParityRow, ParityStatus, ParityArea, Localized } from './types';
