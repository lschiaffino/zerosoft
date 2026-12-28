/**
 * Track — paquete de la app del sidebar de tickets de Zendesk (app privada).
 *
 * Los archivos fijos viven en extensions/zendesk/assets (HTML, JS, CSS y
 * logos). Al descargar se suman el manifest, las traducciones de Zendesk y
 * assets/strings.js con el origen de este servidor y los textos en en/es/pt.
 * El admin lo sube en Zendesk (Upload private app) y pega una API key de
 * zerosoft en el ajuste seguro `zerosoft_key`; la app llama a
 * /api/v1/track/tickets por el proxy de Zendesk.
 */
import en from '@/messages/en/track.json';
import es from '@/messages/es/track.json';
import pt from '@/messages/pt/track.json';
import type { ZipInput } from './zip-writer';

const LOCALES = { en, es, pt } as const;

export const ZENDESK_APP_FILES = ['iframe.html', 'app.js', 'app.css', 'logo.png', 'logo-small.png'] as const;

/** Host que la app puede llamar con la key (domainWhitelist del manifest). */
export function zendeskAppHost(origin: string): string {
  return new URL(origin).host;
}

export function zendeskManifest(origin: string): Record<string, unknown> {
  return {
    name: 'zerosoft Track',
    author: { name: 'zerosoft', email: 'hola@zerosoft.ai', url: 'https://zerosoft.ai' },
    defaultLocale: 'en',
    private: true,
    location: { support: { ticket_sidebar: { url: 'assets/iframe.html', flexible: true } } },
    version: '1.0.0',
    frameworkVersion: '2.0',
    domainWhitelist: [zendeskAppHost(origin)],
    parameters: [{ name: 'zerosoft_key', type: 'text', secure: true, required: true }],
  };
}

function translations(locale: keyof typeof LOCALES): Record<string, unknown> {
  const s = { ...en.supportApp, ...LOCALES[locale].supportApp };
  const z = { ...en.integrations.zendesk, ...LOCALES[locale].integrations.zendesk };
  return {
    app: {
      name: 'zerosoft Track',
      short_description: z.appTitle,
      long_description: z.help,
      installation_instructions: z.appSteps,
      parameters: { zerosoft_key: { label: z.keyLabel, helpText: s.noKey } },
    },
  };
}

/** assets/strings.js: origen de la API y textos de la app. */
export function zendeskStringsJs(origin: string): string {
  const strings = Object.fromEntries(
    (Object.keys(LOCALES) as Array<keyof typeof LOCALES>).map((l) => [l, { ...en.supportApp, ...LOCALES[l].supportApp, priorities: { ...en.priorities, ...LOCALES[l].priorities } }]),
  );
  return `window.ZS_ORIGIN = ${JSON.stringify(origin)};\nwindow.ZS_STRINGS = ${JSON.stringify(strings)};\n`;
}

/** Archivos del zip: los fijos (`assets`, por nombre) más los que dependen del servidor. */
export function zendeskAppFiles(origin: string, assets: Record<string, Uint8Array | string>): ZipInput[] {
  const files: ZipInput[] = [
    { name: 'manifest.json', data: `${JSON.stringify(zendeskManifest(origin), null, 2)}\n`, deflate: true },
    { name: 'translations/en.json', data: `${JSON.stringify(translations('en'), null, 2)}\n`, deflate: true },
    { name: 'translations/es.json', data: `${JSON.stringify(translations('es'), null, 2)}\n`, deflate: true },
    { name: 'translations/pt-br.json', data: `${JSON.stringify(translations('pt'), null, 2)}\n`, deflate: true },
    { name: 'assets/strings.js', data: zendeskStringsJs(origin), deflate: true },
  ];
  for (const name of ZENDESK_APP_FILES) {
    const data = assets[name];
    if (data === undefined) throw new Error(`missing ${name}`);
    files.push({ name: `assets/${name}`, data, deflate: !name.endsWith('.png') });
  }
  return files;
}
