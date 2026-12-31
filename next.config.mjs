import createNextIntlPlugin from 'next-intl/plugin';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Changelog y migraciones de a un archivo por cambio: se arman las listas antes de dev y build. La imagen Docker
// final no trae scripts/ (las listas ya quedaron compiladas en el build), así que ahí se saltea.
if (existsSync(new URL('./scripts/gen-fragments.mjs', import.meta.url))) {
  const { genFragments } = await import('./scripts/gen-fragments.mjs');
  genFragments();
}

// La copia de React de Next 15 tira #418 al hidratar si un elemento del HTML suspende por un hijo que todavía no
// llegó (scripts/patch-react-hydration-replay.mjs): se le agrega el arreglo de React 19.3 antes de dev y build. La
// imagen Docker final no trae scripts/ y ya viene con el react-dom arreglado del build.
if (existsSync(new URL('./scripts/patch-react-hydration-replay.mjs', import.meta.url))) {
  const { patchReactHydrationReplay } = await import('./scripts/patch-react-hydration-replay.mjs');
  patchReactHydrationReplay();
}

// Mermaid para el iframe con sandbox que dibuja los diagramas (public/sandbox/mermaid.html): se copia de
// node_modules a public/vendor antes de dev y build (no va en el repo). Solo si falta o es distinta (se compara el
// contenido): en la imagen Docker (public de solo lectura para el usuario que corre el servidor) ya viene del build.
// Se escribe aparte y se renombra, así un servidor que la está sirviendo nunca lee una copia a medias.
try {
  const from = new URL('./node_modules/mermaid/dist/mermaid.min.js', import.meta.url);
  const to = new URL('./public/vendor/mermaid.min.js', import.meta.url);
  const want = existsSync(from) ? readFileSync(from) : null;
  if (want && (!existsSync(to) || !readFileSync(to).equals(want))) {
    mkdirSync(new URL('./public/vendor/', import.meta.url), { recursive: true });
    const tmp = new URL(`./public/vendor/.mermaid-${process.pid}.tmp`, import.meta.url);
    try {
      writeFileSync(tmp, want);
      renameSync(tmp, to);
    } finally {
      // Si algo falló a mitad de camino, no queda la copia a medias en public.
      rmSync(tmp, { force: true });
    }
  }
} catch {
  // Sin permiso de escritura: se usa la copia que haya (o los diagramas se ven como código).
}

// El conversor de Mermaid a formas de Excalidraw para el iframe con sandbox de Board
// (public/sandbox/mermaid-excalidraw.html): se arma de node_modules con esbuild (scripts/sandbox) antes de dev y
// build, solo si falta o cambió. La imagen Docker final no trae scripts/: ahí ya viene armado del build.
if (existsSync(new URL('./scripts/sandbox/build-mermaid-to-excalidraw.mjs', import.meta.url))) {
  try {
    const { ensureMermaidToExcalidrawBundle } = await import('./scripts/sandbox/build-mermaid-to-excalidraw.mjs');
    await ensureMermaidToExcalidrawBundle(fileURLToPath(new URL('.', import.meta.url)));
  } catch (err) {
    // Sin esbuild o sin permiso de escritura: Board avisa que no pudo pasar el Mermaid a formas.
    console.warn('[board] mermaid-to-excalidraw sandbox bundle not built:', err instanceof Error ? err.message : err);
  }
}

const withNextIntl = createNextIntlPlugin('./i18n/request.ts');

/**
 * Caminos (sin la barra inicial) a los que no se les pone el frame-ancestors de las páginas públicas: la API, los
 * archivos de Next y de los iframes con sandbox, los que ya mandan su propia política desde la ruta (los archivos
 * subidos y la página de un link corto: un header de acá pisaría el suyo), y lo que se embebe en cualquier sitio por
 * diseño (con o sin idioma).
 */
const FRAME_FREE = [
  'api/',
  '_next/',
  'sandbox/',
  'vendor/',
  'uploads/',
  'r/',
  '(?:(?:en|es|pt)/)?(?:f|book|stats)(?:/|$)',
  '(?:(?:en|es|pt)/)?v/[^/]+/embed(?:/|$)',
];

/**
 * El host de la vista previa privada de Crew (CREW_PREVIEW_HOST, lib/crew/preview-host.ts: crew-preview.<dominio> o
 * <workspace>.crew-preview.<dominio>): todo camino va al proxy y ningún header de la app se le pone (la respuesta trae
 * su propia CSP con sandbox, y un frame-ancestors de acá no dejaría a la app enmarcarla). Se reconoce por el nombre
 * porque estas reglas se arman en el build. Mantener igual a PREVIEW_HOST_RE.
 */
const CREW_PREVIEW_HOST = [{ type: 'host', value: '(?:[a-z0-9-]+\\.)?crew-preview\\.[a-z0-9.-]+' }];

// El host de nuestro Blob no es secreto (está en cada URL pública) y el Markdown lo necesita en el navegador.
const blobStore = /^vercel_blob_rw_([A-Za-z0-9]+)_/.exec(process.env.BLOB_READ_WRITE_TOKEN ?? '');

/**
 * Vercel solo construye main, y a main solo entra lo que pasó el CI (el check requerido "CI result" corre
 * `npm run typecheck` y `npm run lint`). Repetirlos dentro de `next build` en Vercel costaba ~3 de los ~10 min de
 * cada build en una máquina de 14 núcleos (Build CPU Minutes es casi todo el gasto del proyecto).
 * El job `build` del CI tampoco los repite (NEXT_SKIP_BUILD_CHECKS=1): el job `check` de la misma corrida ya los
 * corre, y el chequeo de tipos dentro del build sumaba un proceso más al heap de 10 GB y el runner lo mataba
 * por memoria (25/12). Fuera de eso (local, Docker, self-host) `next build` los sigue corriendo.
 *
 * @param {Record<string, string | undefined>} [env]
 */
export function buildChecksConfig(env = process.env) {
  if (env.VERCEL !== '1' && env.NEXT_SKIP_BUILD_CHECKS !== '1') return {};
  return { eslint: { ignoreDuringBuilds: true }, typescript: { ignoreBuildErrors: true } };
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...buildChecksConfig(),
  env: {
    // Commit del build: la pestaña lo compara con /api/version para avisar que hay versión nueva.
    NEXT_PUBLIC_BUILD_ID: (process.env.APP_BUILD_ID || process.env.VERCEL_GIT_COMMIT_SHA || '').trim(),
    NEXT_PUBLIC_OWN_BLOB_HOST: blobStore ? `${blobStore[1].toLowerCase()}.public.blob.vercel-storage.com` : '',
  },
  // El <title> va siempre en el <head>: con metadata en streaming cae en el <body> y compite
  // con la hidratación (error #418 intermitente en rutas con loading.tsx).
  htmlLimitedBots: /.*/,
  reactStrictMode: true,
  // Caché del router en el navegador: una precarga completa (IntentPrefetch, al dejar el puntero
  // sobre un link de la app) sirve 30 s, no los 5 min de Next; las páginas dinámicas, nada.
  experimental: { staleTimes: { dynamic: 0, static: 30 } },
  // geoip-lite reads its .dat data files from paths relative to its own
  // __dirname at require time, which breaks when webpack bundles it.
  // Keep it external so it is required from node_modules at runtime.
  // playwright-core (runner local de Robots) se carga de node_modules en runtime.
  serverExternalPackages: ['geoip-lite', 'playwright-core', '@napi-rs/canvas'],
  // Board: Excalidraw importa el conversor de Mermaid a formas para el diálogo de texto a diagrama y para pegar
  // Mermaid. Ese import va a lib/board/mermaid-to-excalidraw-sandbox.ts, que corre el conversor en un iframe con
  // sandbox y sin red (el conversor real dibuja el diagrama con Mermaid para medirlo).
  webpack(config) {
    config.resolve.alias = {
      ...config.resolve.alias,
      '@excalidraw/mermaid-to-excalidraw$': fileURLToPath(new URL('./lib/board/mermaid-to-excalidraw-sandbox.ts', import.meta.url)),
    };
    return config;
  },
  turbopack: { resolveAlias: { '@excalidraw/mermaid-to-excalidraw': './lib/board/mermaid-to-excalidraw-sandbox.ts' } },
  // La descarga de la extensión de Chrome arma el zip leyendo extensions/chrome en runtime.
  outputFileTracingIncludes: {
    // Send: pdf.js (worker y fuentes estándar) y el lienzo nativo se cargan en runtime.
    '/api/send/**': ['./lib/send/render-worker.mjs', './node_modules/pdfjs-dist/package.json', './node_modules/pdfjs-dist/legacy/build/**/*', './node_modules/pdfjs-dist/standard_fonts/**/*', './node_modules/pdfjs-dist/cmaps/**/*', './node_modules/pdfjs-dist/wasm/**/*', './node_modules/@napi-rs/canvas*/**/*'],
    '/api/cron/send-render': ['./lib/send/render-worker.mjs', './node_modules/pdfjs-dist/package.json', './node_modules/pdfjs-dist/legacy/build/**/*', './node_modules/pdfjs-dist/standard_fonts/**/*', './node_modules/pdfjs-dist/cmaps/**/*', './node_modules/pdfjs-dist/wasm/**/*', './node_modules/@napi-rs/canvas*/**/*'],
    '/api/crm/extension/download': ['./extensions/chrome/**/*'],
    // La app del sidebar de Zendesk (lib/track-zendesk-app.ts) también se arma en runtime.
    '/api/track/zendesk/app': ['./extensions/zendesk/**/*'],
    // Imágenes OG (lib/og-card.tsx): las fuentes de la marca y los posts del blog, leídos en runtime.
    '/api/og/[...card]': ['./lib/og-fonts/*.ttf', './content/blog/**/*.md'],
    // sitemap.xml lista los posts leyendo content/blog en runtime: sin esto el sitemap de producción salía sin posts.
    '/sitemap.xml': ['./content/blog/**/*.md'],
  },
  // El widget de Chat corre embebido en sitios de terceros y llama a estos
  // endpoints públicos (sin cookies). Next responde el preflight OPTIONS solo;
  // estos headers lo habilitan cross-origin.
  // Slugs de blog renombrados: el viejo redirige para siempre al nuevo.
  async redirects() {
    const renamed = [['open-source-no-es-gratis-es-libre', 'gratis-vs-libre']];
    // La analítica de producto se llamaba Analytics y ahora es Pulse (/app/pulse); /app/analytics es el
    // Analytics nuevo (tipo Metabase). Las secciones que solo existen en Pulse redirigen para siempre; sql y
    // subscriptions, de forma temporal (el nombre podría volver a usarse).
    const pulseOnly = 'actions|alerts|annotations|cohorts|errors|events|experiments|flags|groups|heatmaps|insights|llm|persons|projects|replay|surveys';
    const pulseMoved = 'sql|subscriptions';
    // Ninguna en el host de la vista previa de Crew: ahí todo camino es del dev server.
    return [
      { source: `/:locale(en|es|pt)/app/analytics/:section(${pulseOnly})/:rest*`, destination: '/:locale/app/pulse/:section/:rest*', permanent: true },
      { source: `/app/analytics/:section(${pulseOnly})/:rest*`, destination: '/app/pulse/:section/:rest*', permanent: true },
      { source: `/:locale(en|es|pt)/app/analytics/:section(${pulseMoved})/:rest*`, destination: '/:locale/app/pulse/:section/:rest*', permanent: false },
      { source: `/app/analytics/:section(${pulseMoved})/:rest*`, destination: '/app/pulse/:section/:rest*', permanent: false },
      // Los lectores de feeds prueban estas rutas en la raíz: el feed real vive en /en/blog.
      // Solo rutas con punto: una sin punto (como /feed) puede ser el slug de un link corto en cualquier dominio.
      ...['/rss.xml', '/feed.xml'].map((source) => ({ source, destination: '/en/blog/rss.xml', permanent: true })),
      { source: '/atom.xml', destination: '/en/blog/atom.xml', permanent: true },
      // Demo estática en public/aurea (concepto de rediseño para mostrar). Solo en zerosoft.ai: en un dominio de
      // links cortos /aurea puede ser el slug de un link.
      ...['/aurea', '/aurea/'].map((source) => ({ source, destination: '/aurea/index.html', permanent: false, has: [{ type: 'host', value: '(?:www\\.)?zerosoft\\.ai' }] })),
      ...renamed.flatMap(([from, to]) => [
        { source: `/:locale(en|es|pt)/blog/${from}`, destination: `/:locale/blog/${to}`, permanent: true },
        { source: `/blog/${from}`, destination: `/blog/${to}`, permanent: true },
      ]),
      // Groups pasó a llamarse Lines: las URLs viejas (con o sin idioma, y cualquier subruta) van a las nuevas.
      // La API (/api/groups, incluido el webhook de Evolution) no cambia.
      ...[
        ['app/groups', 'app/lines'],
        ['products/groups', 'products/lines'],
      ].flatMap(([from, to]) => [
        { source: `/:locale(en|es|pt)/${from}`, destination: `/:locale/${to}`, permanent: true },
        { source: `/:locale(en|es|pt)/${from}/:path*`, destination: `/:locale/${to}/:path*`, permanent: true },
        { source: `/${from}`, destination: `/${to}`, permanent: true },
        { source: `/${from}/:path*`, destination: `/${to}/:path*`, permanent: true },
      ]),
    ].map((r) => ({ ...r, missing: CREW_PREVIEW_HOST }));
  },
  // Subidas locales (sin Blob): /uploads/* siempre pasa por la ruta que
  // chequea carpeta y pone headers seguros. beforeFiles corre antes de mirar
  // public/, así que un archivo viejo en public/uploads nunca sale estático.
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/:path*', has: CREW_PREVIEW_HOST, destination: '/api/crew/preview-proxy/:path*' },
        { source: '/uploads/:path*', destination: '/api/uploads/:path*' },
        // sitemap.xml de cada tienda de Shop (lib/shop-storefront.ts).
        { source: '/store/:handle/sitemap.xml', destination: '/api/shop/public/:handle/sitemap' },
        // sitemap.xml de cada página de empleos de Hiring (lib/hiring/careers.ts).
        { source: '/careers/:handle/sitemap.xml', destination: '/api/hiring/public/:handle/sitemap' },
        // Lista de puestos para embeber en el sitio de la empresa (lib/hiring/embed.ts).
        { source: '/careers/:handle/embed.js', destination: '/api/hiring/public/:handle/embed' },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    const cors = [
      { key: 'Access-Control-Allow-Origin', value: '*' },
      { key: 'Access-Control-Allow-Methods', value: 'GET, POST, OPTIONS' },
      { key: 'Access-Control-Allow-Headers', value: 'content-type' },
      { key: 'Access-Control-Max-Age', value: '86400' },
    ];
    return [
      // Base de todo el sitio: solo HTTPS (el navegador lo ignora en http, así que no molesta en
      // self-host sin TLS), sin adivinar tipos de archivo y sin mandar la ruta completa a otros sitios.
      {
        missing: CREW_PREVIEW_HOST,
        source: '/:path*',
        headers: [
          { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // Cámara, micrófono y pantalla (Rec, Voice, Calls) solo para nuestro origen; lo que no usamos, apagado.
          {
            key: 'Permissions-Policy',
            value: 'camera=(self), microphone=(self), display-capture=(self), geolocation=(), usb=(), serial=(), hid=(), bluetooth=(), midi=(), browsing-topics=()',
          },
        ],
      },
      // Páginas públicas (centro de ayuda, Docs y pizarras compartidas, firmas, facturas, el sitio…): solo dentro de
      // nuestras propias páginas (un documento que muestra una pizarra, la ayuda con sus embeds), nunca enmarcadas
      // por otro sitio (clickjacking). Afuera de esta regla: la API, los archivos de Next, los iframes con sandbox y
      // lo que se embebe en cualquier sitio por diseño, que sigue sin restricción: formularios (Forms y CRM, /f),
      // reservas (/book), tableros compartidos de Analytics y BI (/stats) y videos de Rec (/v/<share>/embed).
      {
        missing: CREW_PREVIEW_HOST,
        source: `/:path((?!${FRAME_FREE.join('|')}).*)`,
        headers: [{ key: 'Content-Security-Policy', value: "frame-ancestors 'self'" }],
      },
      // La app y el login no se enmarcan desde otros sitios (clickjacking). Lo que sí se embebe
      // (formularios, Pulse, Rec, widgets) vive fuera de /app.
      {
        missing: CREW_PREVIEW_HOST,
        source: '/:locale(en|es|pt)/:area(app|auth)/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          // Además, ni plugins (<object>/<embed>) ni un <base> inyectado. Un header de acá pisa al de la
          // ruta (no se suman): por eso no va en la base de todo el sitio, donde taparía el sandbox de los archivos.
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'; object-src 'none'; base-uri 'self'" },
        ],
      },
      // Pantallas de permisos de OAuth: nunca dentro de un iframe (clickjacking).
      {
        missing: CREW_PREVIEW_HOST,
        source: '/:locale(en|es|pt)/oauth/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
      // Visor de Send: un documento confidencial, sin iframes ajenos, sin referer y sin recursos de otros orígenes salvo el logo.
      {
        missing: CREW_PREVIEW_HOST,
        source: '/:locale(en|es|pt)/send/:token',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          {
            key: 'Content-Security-Policy',
            value: `default-src 'self'; script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'production' ? '' : " 'unsafe-eval'"}; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; media-src 'self'; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
          },
        ],
      },
      {
        missing: CREW_PREVIEW_HOST,
        source: '/api/chat/:route(identify|messages|csat|read|typing|help|history|outbound|visitor)',
        headers: cors,
      },
      { missing: CREW_PREVIEW_HOST, source: '/api/chat/messages/upload', headers: cors },
      // Reproductor de grabaciones: lo grabado puede apuntar a cualquier URL, y el visor no la pide.
      {
        missing: CREW_PREVIEW_HOST,
        source: '/:locale(en|es|pt)/app/pulse/replay/:id',
        headers: [{ key: 'Content-Security-Policy', value: "img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-src 'self' about:; frame-ancestors 'self'" }],
      },
      // Diagramas Mermaid: se dibujan en un iframe con sandbox que no puede pedir nada a la red (ni imágenes, ni
      // CSS que cargue algo, ni fetch). Solo lo enmarca la app.
      {
        missing: CREW_PREVIEW_HOST,
        source: '/sandbox/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value:
              "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; media-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
          },
          { key: 'X-Robots-Tag', value: 'noindex' },
        ],
      },
      // Snippet de Analytics: se importa como módulo desde sitios de terceros.
      { missing: CREW_PREVIEW_HOST, source: '/:file(zs\\.js|zs\\.mjs)', headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }, { key: 'Cache-Control', value: 'public, max-age=3600' }] },
    ];
  },
};

export default withNextIntl(nextConfig);
