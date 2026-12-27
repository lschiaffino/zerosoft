'use client';

import { useEffect } from 'react';
import { initSpeed } from '@/lib/speed/client';

/** Mide la carga de la app en una muestra de las sesiones (lib/speed/client.ts). No dibuja nada. */
export default function SpeedBeacon() {
  useEffect(() => {
    initSpeed();
  }, []);
  return null;
}
