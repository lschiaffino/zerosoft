/**
 * Tope de filas de "Exportar la vista" según dónde corre. En una request es
 * EXPORT_VIEW_CAP (la descarga directa); el export por mail
 * (lib/crm-export-jobs.ts) corre el mismo handler en segundo plano con un tope
 * más alto. Es solo un AsyncLocalStorage en memoria: ningún parámetro, header
 * ni cookie lo sube desde afuera. Server-only.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { EXPORT_VIEW_CAP } from './crm-list-matching';

/** Tope del export por mail (vistas de más de EXPORT_VIEW_CAP filas). */
export const BACKGROUND_EXPORT_CAP = 100_000;

const store = new AsyncLocalStorage<{ cap: number }>();

export function viewExportCap(): number {
  return store.getStore()?.cap ?? EXPORT_VIEW_CAP;
}

export function runWithExportCap<T>(cap: number, fn: () => Promise<T>): Promise<T> {
  return store.run({ cap }, fn);
}
