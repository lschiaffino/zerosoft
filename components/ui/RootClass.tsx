'use client';

import { useLayoutEffect } from 'react';
import { holdRootClass, rootClassScript, type RootClassName } from '@/lib/root-class';

/** Tiene la clase puesta en <html> mientras `on` sea verdadero y el componente esté montado. */
export function useRootClass(name: RootClassName, on = true) {
  useLayoutEffect(() => (on ? holdRootClass(name) : undefined), [name, on]);
}

/**
 * Marca en <html> que el elemento que lo contiene está en pantalla (lib/root-class.ts). El script la pone al leer
 * el HTML del servidor, antes del primer paint; el efecto la mantiene en las navegaciones del cliente y la saca
 * cuando el elemento se desmonta. `nonce`: el de la CSP (lib/csp.ts).
 */
export default function RootClass({ name, nonce }: { name: RootClassName; nonce?: string }) {
  useRootClass(name);
  return <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: rootClassScript(name) }} />;
}
