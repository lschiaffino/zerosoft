import { parsePatch } from './types';

/**
 * Llevarse los cambios de una tarea o de un workspace a tu máquina: el diff guardado como archivo .patch para
 * `git apply`, y el comando para bajar la rama cuando ya está en GitHub. Sin DOM, para poder probarlo solo.
 */

/** Lo que dice el panel antes de dejar copiar o bajar el patch. */
export interface PatchExportInfo {
  /** El patch entero se puede usar (no quedó cortado por el tope de tamaño). */
  ok: boolean;
  /** Archivos binarios: el diff de git solo dice que cambiaron, `git apply` no los trae. */
  binary: string[];
  /** Se taparon secretos en el diff, así que esas líneas no van a coincidir al aplicarlo. */
  redacted: boolean;
}

export function patchExportInfo(patch: string, truncated: boolean): PatchExportInfo {
  const binary = parsePatch(patch)
    .filter((f) => f.binary)
    .map((f) => f.path);
  return { ok: !truncated && patch.trim().length > 0, binary, redacted: patch.includes('[redacted]') };
}

/** Nombre del archivo a bajar, a partir de la rama: `crew/arreglar-login` → `crew-arreglar-login.patch`. */
export function patchFileName(branch: string): string {
  const base = branch
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80)
    .replace(/[-.]+$/g, '');
  return `${base || 'crew-changes'}.patch`;
}

/** Comilla simple para zsh/bash/sh cuando hace falta; los nombres comunes de rama quedan tal cual. */
export function shellArg(s: string): string {
  return /^[A-Za-z0-9._\/@+=:,-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

/** Cómo se aplica el archivo bajado, desde la raíz del repo. */
export function applyCommand(fileName: string): string {
  return `git apply ${shellArg(fileName)}`;
}

/**
 * Cómo bajar la rama ya subida a GitHub y pasarte a ella. Null si el nombre no se puede poner en un comando sin que
 * git lo lea como una opción.
 */
export function checkoutCommand(branch: string): string | null {
  const b = branch.trim();
  if (!b || b.startsWith('-')) return null;
  const arg = shellArg(b);
  return `git fetch origin ${arg} && git switch ${arg}`;
}
