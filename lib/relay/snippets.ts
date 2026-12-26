/**
 * Relay: los ejemplos para copiar (curl, Node y Python) de un envío por la API v1. Puro: lo usan la página y el
 * playground, y los tests. La key nunca se conoce acá: va el marcador o lo que la persona pegó en su navegador.
 */

export const RELAY_SEND_PATH = '/api/v1/groups/messages';
export const RELAY_KEY_PLACEHOLDER = 'zs_YOUR_API_KEY';

export interface RelaySendBody {
  /** Id del número de Lines que manda. */
  from: string;
  /** Teléfono de destino, con código de país. */
  to: string;
  body: string;
}

export interface SnippetInput extends RelaySendBody {
  /** Origen de la app, sin barra final (https://zerosoft.ai). */
  origin: string;
  key?: string;
}

export const SNIPPET_LANGS = ['curl', 'node', 'python'] as const;
export type SnippetLang = (typeof SNIPPET_LANGS)[number];

export function sendUrl(origin: string): string {
  return `${origin.replace(/\/+$/, '')}${RELAY_SEND_PATH}`;
}

/** El cuerpo tal como sale por la red: las mismas tres claves, en este orden. */
export function sendBody(input: RelaySendBody): RelaySendBody {
  return { from: input.from, to: input.to, body: input.body };
}

/** Un valor entre comillas simples de shell: la comilla simple se cierra, se escapa y se vuelve a abrir. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Un string de Python entre comillas dobles (JSON es un literal válido salvo por los caracteres fuera del BMP, que también lo son). */
function pyString(value: string): string {
  return JSON.stringify(value);
}

export function curlSnippet(input: SnippetInput): string {
  const key = input.key || RELAY_KEY_PLACEHOLDER;
  return [
    `curl -X POST ${shellQuote(sendUrl(input.origin))} \\`,
    `  -H ${shellQuote(`Authorization: Bearer ${key}`)} \\`,
    `  -H 'Content-Type: application/json' \\`,
    `  -d ${shellQuote(JSON.stringify(sendBody(input)))}`,
  ].join('\n');
}

export function nodeSnippet(input: SnippetInput): string {
  const key = input.key || RELAY_KEY_PLACEHOLDER;
  const body = JSON.stringify(sendBody(input), null, 2)
    .split('\n')
    .map((line, i) => (i === 0 ? line : `  ${line}`))
    .join('\n');
  return [
    `const res = await fetch(${JSON.stringify(sendUrl(input.origin))}, {`,
    `  method: 'POST',`,
    `  headers: {`,
    `    Authorization: ${JSON.stringify(`Bearer ${key}`)},`,
    `    'Content-Type': 'application/json',`,
    `  },`,
    `  body: JSON.stringify(${body}),`,
    `});`,
    `console.log(res.status, await res.json());`,
  ].join('\n');
}

export function pythonSnippet(input: SnippetInput): string {
  const key = input.key || RELAY_KEY_PLACEHOLDER;
  const b = sendBody(input);
  return [
    `import requests`,
    ``,
    `res = requests.post(`,
    `    ${pyString(sendUrl(input.origin))},`,
    `    headers={"Authorization": ${pyString(`Bearer ${key}`)}},`,
    `    json={"from": ${pyString(b.from)}, "to": ${pyString(b.to)}, "body": ${pyString(b.body)}},`,
    `)`,
    `print(res.status_code, res.json())`,
  ].join('\n');
}

export function snippetFor(lang: SnippetLang, input: SnippetInput): string {
  if (lang === 'node') return nodeSnippet(input);
  if (lang === 'python') return pythonSnippet(input);
  return curlSnippet(input);
}

/** El pedido crudo que muestra el playground (sin la key). */
export function rawRequest(input: SnippetInput): string {
  return [`POST ${RELAY_SEND_PATH}`, `Authorization: Bearer ${input.key || RELAY_KEY_PLACEHOLDER}`, 'Content-Type: application/json', '', JSON.stringify(sendBody(input), null, 2)].join('\n');
}
