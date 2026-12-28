import { defineConfig } from 'vitest/config';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { genFragments } from './scripts/gen-fragments.mjs';
import { patchReactHydrationReplay } from './scripts/patch-react-hydration-replay.mjs';

// Changelog y migraciones de a un archivo por cambio (scripts/gen-fragments.mjs).
genFragments();
// El arreglo de React para el #418 al hidratar (lo prueba tests/unit/react-hydration-replay.test.ts).
patchReactHydrationReplay();

// Cada corrida usa una base SQLite nueva en el tmp del sistema.
const dbFile = path.join(os.tmpdir(), `zerosoft-test-${process.pid}-${Date.now()}.db`);

export default defineConfig({
  resolve: { alias: { '@': path.dirname(fileURLToPath(import.meta.url)) } },
  // tsconfig deja el JSX a Next (preserve): los tests que renderizan componentes (.tsx) con
  // react-dom/server lo necesitan transformado.
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    fileParallelism: false,
    // Las que corren todas las migraciones sobre una base vacía tardan más de 5 s en un runner cargado.
    testTimeout: 20_000,
    // PERSONAL_SPACE_ENABLED: los tests de siempre usan el espacio personal; tests/unit/personal-space.test.ts lo apaga.
    env: { TURSO_DATABASE_URL: `file:${dbFile}`, NEXTAUTH_SECRET: 'test-secret', PERSONAL_SPACE_ENABLED: '1' },
  },
});
