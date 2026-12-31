// ESLint flat config (ESLint 10, eslint-config-next 16). Mantiene lo que hacía .eslintrc.json:
// next/core-web-vitals, solo .ts/.tsx, sin carpetas con punto y las mismas carpetas fuera.
import { defineConfig, globalIgnores } from 'eslint/config';
import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';

// eslint-plugin-react-hooks 7 suma a "recommended" las reglas del React Compiler. Con .eslintrc solo
// corrían estas dos: las demás quedan apagadas hasta que alguien las active a propósito.
const hooksRulesKept = new Set(['react-hooks/rules-of-hooks', 'react-hooks/exhaustive-deps']);
const hooksCompilerRulesOff = Object.fromEntries(
  nextCoreWebVitals
    .flatMap((c) => Object.keys(c.rules ?? {}))
    .filter((name) => name.startsWith('react-hooks/') && !hooksRulesKept.has(name))
    .map((name) => [name, 'off']),
);

export default defineConfig([
  globalIgnores([
    'public/**',
    'scripts/_*',
    'desktop/**',
    'services/**',
    // Como .eslintrc: archivos y carpetas con punto fuera (.claude/worktrees, .next, .vercel...).
    '**/.*',
    '**/.*/**',
    // `--ext .ts,.tsx`: el JavaScript no se revisaba.
    '**/*.{js,jsx,mjs,cjs}',
  ]),
  ...nextCoreWebVitals,
  {
    linterOptions: {
      // ESLint 8 no avisaba de los eslint-disable que sobran; desde 9 sí, y con --max-warnings=0 cortaba.
      reportUnusedDisableDirectives: 'off',
    },
    rules: {
      ...hooksCompilerRulesOff,
      // Nueva en @next/eslint-plugin-next 16. window.location.assign/href se usa a propósito para una carga
      // completa (cambio de workspace, SSO, salir); con useRouter() la sesión nueva no se leería.
      '@next/next/no-location-assign-relative-destination': 'off',
    },
  },
  {
    files: ['components/shop/**/*.tsx'],
    rules: {
      '@next/next/no-img-element': 'off',
    },
  },
]);
